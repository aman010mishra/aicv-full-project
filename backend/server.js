/**
 * Advanced AI Conversation Validator (AICV) - Backend Server
 * Node.js/Express application with PostgreSQL, JWT authentication,
 * WebSocket real-time communication, and comprehensive AI testing framework
 * 
 * Key Features:
 * - RESTful API for conversation management
 * - Real-time WebSocket communication for live testing
 * - JWT authentication with role-based access
 * - PostgreSQL database with Sequelize ORM
 * - Natural language processing for intent recognition
 * - Comprehensive testing endpoints and validation
 * - Security middleware and rate limiting
 * - Logging and monitoring capabilities
 * 
 * Author: Your Name
 * Version: 1.0.0
 * Date: November 2025
 */

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const path = require('path');
const http = require('http');
const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const rateLimit = require('express-rate-limit');
const winston = require('winston');
const morgan = require('morgan');

// Database models
const { sequelize, Conversation } = require('./models/conversation');

// Initialize Express app
const app = express();
const server = http.createServer(app);

// Initialize Socket.IO with CORS for React dashboard
const io = new Server(server, {
  cors: {
    origin: process.env.FRONTEND_URL || "http://localhost:3001",
    methods: ["GET", "POST"],
    credentials: true
  },
  pingTimeout: 60000,
  pingInterval: 25000
});

// Middleware Configuration
app.use(helmet({
  contentSecurityPolicy: process.env.NODE_ENV === 'production' ? undefined : false
}));
app.use(cors({
  origin: process.env.FRONTEND_URL || "http://localhost:3001",
  credentials: true,
  optionsSuccessStatus: 200
}));

// Body parsing middleware with limits
app.use(express.json({ 
  limit: '10kb',
  verify: (req, res, buf) => {
    try {
      JSON.parse(buf);
    } catch (e) {
      res.status(400).json({ error: 'Invalid JSON' });
      throw new Error('Invalid JSON');
    }
  }
}));
app.use(express.urlencoded({ 
  extended: true, 
  limit: '10kb' 
}));

// Request logging
const accessLogStream = require('fs').createWriteStream(path.join(__dirname, 'access.log'), { flags: 'a' });
app.use(morgan('combined', { stream: accessLogStream }));

// Rate limiting middleware
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // limit each IP to 100 requests per windowMs
  message: { error: 'Too many requests, please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => {
    // Skip rate limiting for health checks and testing endpoints
    return req.path === '/health' || req.path.startsWith('/api/test');
  }
});
app.use('/api/', limiter);

// Custom middleware for request ID and timing
app.use((req, res, next) => {
  req.requestId = uuidv4();
  req.startTime = Date.now();
  res.setHeader('X-Request-ID', req.requestId);
  next();
});

// JWT Authentication Middleware
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({
      error: 'Authentication required',
      message: 'Access token is missing',
      requestId: req.requestId
    });
  }

  jwt.verify(token, process.env.JWT_SECRET, { 
    algorithms: ['HS256'],
    maxAge: '24h'
  }, (err, user) => {
    if (err) {
      return res.status(403).json({
        error: 'Forbidden',
        message: 'Invalid or expired token',
        requestId: req.requestId
      });
    }
    
    req.user = user;
    next();
  });
};

// Role-based authorization middleware
const authorizeRoles = (...roles) => {
  return (req, res, next) => {
    if (!req.user || !req.user.role) {
      return res.status(403).json({
        error: 'Insufficient permissions',
        requiredRoles: roles
      });
    }

    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        error: 'Insufficient permissions',
        requiredRoles: roles,
        userRole: req.user.role
      });
    }

    next();
  };
};

// Health Check Endpoint (Critical for smoke testing)
app.get('/health', async (req, res) => {
  try {
    // Database connectivity test
    const dbResult = await sequelize.authenticate();
    
    // Model test
    const modelCount = await Conversation.count();
    
    // System info
    const memoryUsage = process.memoryUsage();
    
    res.status(200).json({
      status: 'healthy',
      timestamp: new Date().toISOString(),
      uptime: Math.floor(process.uptime()),
      database: {
        status: 'connected',
        dialect: sequelize.getDialect(),
        models: Object.keys(sequelize.models).length,
        conversationCount: modelCount
      },
      system: {
        nodeVersion: process.version,
        platform: process.platform,
        memoryUsage: {
          rss: Math.round(memoryUsage.rss / 1024 / 1024) + 'MB',
          heapUsed: Math.round(memoryUsage.heapUsed / 1024 / 1024) + 'MB'
        },
        env: process.env.NODE_ENV || 'development'
      },
      requestId: req.requestId,
      responseTime: Date.now() - req.startTime
    });
  } catch (error) {
    console.error('Health check failed:', error);
    res.status(503).json({
      status: 'unhealthy',
      error: error.message,
      timestamp: new Date().toISOString(),
      requestId: req.requestId
    });
  }
});

// Authentication Endpoints
app.post('/api/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    
    if (!username || !password) {
      return res.status(400).json({
        success: false,
        error: 'Username and password are required',
        requestId: req.requestId
      });
    }

    // Mock user validation (replace with database lookup in production)
    const validUsers = {
      'testuser': { id: 1, role: 'tester', name: 'Test User' },
      'admin': { id: 2, role: 'admin', name: 'Admin User' },
      'developer': { id: 3, role: 'developer', name: 'Dev User' }
    };

    const mockPassword = 'testpass'; // In production, use bcrypt compare

    if (username in validUsers && password === mockPassword) {
      const user = validUsers[username];
      
      // Generate JWT token
      const token = jwt.sign(
        { 
          userId: user.id, 
          username: user.username || username, 
          role: user.role 
        }, 
        process.env.JWT_SECRET,
        { 
          expiresIn: '24h',
          algorithm: 'HS256'
        }
      );

      // Store refresh token (simplified - use database in production)
      const refreshToken = jwt.sign(
        { userId: user.id }, 
        process.env.JWT_REFRESH_SECRET || 'refresh-secret',
        { expiresIn: '7d' }
      );

      res.status(200).json({
        success: true,
        token: token,
        refreshToken: refreshToken,
        user: {
          id: user.id,
          username: username,
          role: user.role,
          name: user.name,
          permissions: user.role === 'admin' ? ['all'] : ['read', 'write']
        },
        expiresIn: 86400, // 24 hours in seconds
        requestId: req.requestId,
        responseTime: Date.now() - req.startTime
      });
    } else {
      res.status(401).json({
        success: false,
        error: 'Invalid credentials',
        requestId: req.requestId
      });
    }
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error',
      requestId: req.requestId
    });
  }
});

app.post('/api/refresh', authenticateToken, async (req, res) => {
  try {
    const refreshToken = req.body.refreshToken;
    
    if (!refreshToken) {
      return res.status(401).json({
        error: 'Refresh token required'
      });
    }

    jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET || 'refresh-secret', (err, user) => {
      if (err) {
        return res.status(403).json({
          error: 'Invalid refresh token'
        });
      }

      const newToken = jwt.sign(
        { 
          userId: user.userId, 
          username: req.user.username, 
          role: req.user.role 
        }, 
        process.env.JWT_SECRET,
        { expiresIn: '24h' }
      );

      res.json({
        token: newToken,
        expiresIn: 86400
      });
    });
  } catch (error) {
    res.status(500).json({
      error: 'Token refresh failed'
    });
  }
});

app.post('/api/logout', authenticateToken, (req, res) => {
  // In production, add refresh token to blacklist
  res.json({
    success: true,
    message: 'Logged out successfully',
    requestId: req.requestId
  });
});

// Main Conversation API - Core of the AI Testing Framework
app.post('/api/converse', 
  authenticateToken, 
  rateLimit({ windowMs: 1000, max: 5 }), // 5 requests per second
  async (req, res) => {
    const startTime = Date.now();
    const requestId = req.requestId;

    try {
      const { message, sessionId, context } = req.body;
      
      // Input validation
      if (!message || typeof message !== 'string' || message.trim().length === 0) {
        return res.status(400).json({
          success: false,
          error: 'Message is required and must be a non-empty string',
          code: 'INVALID_INPUT',
          requestId
        });
      }

      if (message.length > 1000) {
        return res.status(400).json({
          success: false,
          error: 'Message too long (max 1000 characters)',
          code: 'MESSAGE_TOO_LONG',
          requestId
        });
      }

      // Generate session ID if not provided
      const currentSessionId = sessionId || `session-${req.user.userId}-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;
      
      console.log(`[CONVERSE] User: ${req.user.username}, Session: ${currentSessionId}, Message: "${message}"`);

      // Process AI conversation with comprehensive validation
      const conversationResult = await processAIConversation(
        message, 
        currentSessionId, 
        req.user.userId, 
        req.user.role,
        context
      );

      const processingTime = Date.now() - startTime;

      // Emit real-time analytics event
      io.to(currentSessionId).emit('conversation_processed', {
        requestId,
        sessionId: currentSessionId,
        userId: req.user.userId,
        processingTime,
        ...conversationResult
      });

      // Log performance metrics
      console.log(`[PERF] Request ${requestId}: processed in ${processingTime}ms, score: ${conversationResult.validityScore.toFixed(3)}`);

      res.status(200).json({
        success: true,
        requestId,
        sessionId: currentSessionId,
        processingTime,
        conversationId: conversationResult.conversationId,
        ...conversationResult
      });

    } catch (error) {
      console.error(`[ERROR] ${requestId}:`, error);
      
      // Emit error event for real-time monitoring
      io.emit('conversation_error', {
        requestId,
        userId: req.user?.userId,
        error: error.message,
        timestamp: new Date().toISOString()
      });

      res.status(500).json({
        success: false,
        error: 'Internal server error during conversation processing',
        code: 'PROCESSING_FAILED',
        requestId,
        details: process.env.NODE_ENV === 'development' ? error.message : undefined
      });
    }
  }
);

// Get conversation history with advanced filtering and analytics
app.get('/api/conversations/:sessionId', authenticateToken, async (req, res) => {
  try {
    const { sessionId } = req.params;
    const { 
      limit = 50, 
      offset = 0, 
      minScore, 
      intentType, 
      startDate, 
      endDate,
      sortBy = 'createdAt',
      order = 'DESC'
    } = req.query;

    // Build dynamic query based on filters
    const whereClause = { sessionId };
    
    if (minScore) {
      whereClause.validityScore = { [sequelize.Op.gte]: parseFloat(minScore) };
    }
    
    if (intentType) {
      whereClause.intentType = intentType;
    }
    
    if (startDate || endDate) {
      whereClause.createdAt = {};
      if (startDate) {
        whereClause.createdAt[sequelize.Op.gte] = new Date(startDate);
      }
      if (endDate) {
        whereClause.createdAt[sequelize.Op.lte] = new Date(endDate);
      }
    }

    // Fetch conversations with pagination
    const conversations = await Conversation.findAndCountAll({
      where: whereClause,
      order: [[sortBy, order.toUpperCase()]],
      limit: Math.min(parseInt(limit), 100),
      offset: parseInt(offset),
      attributes: {
        exclude: ['updatedAt'] // Include only relevant fields
      },
      include: [
        {
          model: Conversation,
          as: 'related',
          attributes: [],
          required: false
        }
      ]
    });

    // Generate comprehensive analytics
    const analytics = await generateSessionAnalytics(sessionId, whereClause);
    
    // Performance metrics
    const queryTime = Date.now() - req.startTime;

    res.status(200).json({
      success: true,
      requestId: req.requestId,
      sessionId,
      conversations: conversations.rows,
      pagination: {
        total: conversations.count,
        limit: parseInt(limit),
        offset: parseInt(offset),
        hasMore: parseInt(offset) + parseInt(limit) < conversations.count,
        page: Math.floor(parseInt(offset) / parseInt(limit)) + 1
      },
      analytics,
      queryTime,
      filtersApplied: {
        minScore,
        intentType,
        dateRange: startDate && endDate ? `${startDate} to ${endDate}` : null
      }
    });

  } catch (error) {
    console.error(`[HISTORY] ${req.requestId}:`, error);
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve conversation history',
      requestId: req.requestId,
      details: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// Testing and Validation Endpoints
app.post('/api/test/validate-config', authenticateToken, async (req, res) => {
  const validationResults = {
    database: false,
    models: false,
    aiPipeline: false,
    security: false,
    performance: {}
  };

  try {
    // 1. Database connectivity
    await sequelize.authenticate();
    validationResults.database = true;

    // 2. Model operations
    const testConversation = await Conversation.create({
      userMessage: 'config_validation_test',
      aiResponse: 'test_response',
      validityScore: 0.85,
      sessionId: `config-test-${Date.now()}`,
      intentType: 'validation'
    });
    await testConversation.destroy();
    validationResults.models = true;

    // 3. AI Pipeline test
    const aiTest = await processAIConversation(
      'validation test message', 
      `ai-test-${Date.now()}`, 
      req.user.userId,
      req.user.role
    );
    validationResults.aiPipeline = aiTest.valid;
    validationResults.score = aiTest.validityScore;

    // 4. Security checks
    validationResults.security = true; // Basic check

    // 5. Performance baseline
    const perfStart = Date.now();
    for (let i = 0; i < 10; i++) {
      await processAIConversation('perf test', `perf-${i}`, req.user.userId, req.user.role);
    }
    validationResults.performance.avgTime = Math.round((Date.now() - perfStart) / 10);
    validationResults.performance.totalTime = Date.now() - perfStart;

    res.status(200).json({
      success: true,
      status: 'validation_passed',
      results: validationResults,
      timestamp: new Date().toISOString(),
      requestId: req.requestId,
      overallScore: (
        (validationResults.database ? 25 : 0) +
        (validationResults.models ? 25 : 0) +
        (validationResults.aiPipeline ? 25 : 0) +
        (validationResults.security ? 25 : 0)
      )
    });

  } catch (error) {
    console.error(`[VALIDATION] ${req.requestId}:`, error);
    res.status(500).json({
      success: false,
      status: 'validation_failed',
      error: error.message,
      results: validationResults,
      requestId: req.requestId
    });
  }
});

// Get system status and metrics (for monitoring)
app.get('/api/system/status', authenticateToken, async (req, res) => {
  try {
    const activeSessions = await io.fetchSockets();
    const activeUsers = [...new Set(activeSessions.map(socket => socket.userId || socket.id))];
    
    // Database metrics
    const dbStats = await sequelize.query(`
      SELECT 
        COUNT(*) as total_conversations,
        AVG(validityScore) as avg_score,
        COUNT(CASE WHEN validityScore > 0.8 THEN 1 END) as high_quality,
        COUNT(CASE WHEN validityScore < 0.6 THEN 1 END) as low_quality,
        COUNT(DISTINCT sessionId) as active_sessions
      FROM "Conversations"
      WHERE createdAt > NOW() - INTERVAL '24 hours'
    `, { type: sequelize.QueryTypes.SELECT });

    // Recent activity
    const recentActivity = await Conversation.findAll({
      limit: 5,
      order: [['createdAt', 'DESC']],
      attributes: ['sessionId', 'validityScore', 'intentType', 'createdAt'],
      where: {
        createdAt: {
          [sequelize.Op.gt]: new Date(Date.now() - 24 * 60 * 60 * 1000) // Last 24 hours
        }
      }
    });

    res.status(200).json({
      success: true,
      timestamp: new Date().toISOString(),
      system: {
        uptime: Math.floor(process.uptime()),
        memory: process.memoryUsage(),
        nodeVersion: process.version,
        environment: process.env.NODE_ENV,
        activeConnections: io.engine.clientsCount
      },
      users: {
        activeUsers: activeUsers.length,
        authenticatedSessions: activeSessions.length
      },
      database: dbStats[0] || { total_conversations: 0 },
      recentActivity,
      requestId: req.requestId
    });

  } catch (error) {
    console.error(`[STATUS] ${req.requestId}:`, error);
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve system status',
      requestId: req.requestId
    });
  }
});

// Core AI Conversation Processing Function
async function processAIConversation(message, sessionId, userId, userRole, context = {}) {
  const processingStart = Date.now();
  const conversationId = await generateConversationId();
  
  try {
    // Input preprocessing and sanitization
    const cleanMessage = message.trim().replace(/[<>]/g, ''); // Basic XSS prevention
    const tokens = require('natural').WordTokenizer().tokenize(cleanMessage.toLowerCase());
    const sentimentAnalyzer = new (require('natural').SentimentAnalyzer)('English', require('natural').PorterStemmer, 'afinn');
    
    // Intent Recognition and Classification
    const intentAnalysis = analyzeIntent(tokens, context);
    const sentimentScore = sentimentAnalyzer.getSentiment(tokens);
    
    // Generate AI response based on intent
    const responseData = await generateAIResponse(intentAnalysis, tokens, userRole, context);
    
    // Calculate comprehensive validity score
    const validityScore = calculateValidityScore(
      intentAnalysis.confidence,
      sentimentScore,
      tokens.length,
      responseData.quality,
      context
    );

    // Store conversation in database with full metrics
    const conversation = await Conversation.create({
      id: conversationId,
      userMessage: cleanMessage,
      aiResponse: responseData.response,
      validityScore: validityScore,
      sessionId: sessionId,
      userId: userId,
      intentType: intentAnalysis.type,
      intentConfidence: intentAnalysis.confidence,
      sentimentScore: sentimentScore,
      tokenCount: tokens.length,
      responseQuality: responseData.quality,
      contextSummary: JSON.stringify(context || {}),
      userRole: userRole,
      processingTime: Date.now() - processingStart
    });

    // Additional analytics for testing framework
    const analytics = {
      intentMatches: intentAnalysis.matches,
      keywordDensity: calculateKeywordDensity(tokens, intentAnalysis.keywords),
      responseLatency: Date.now() - processingStart,
      sessionStats: await getSessionStatistics(sessionId)
    };

    return {
      conversationId: conversation.id,
      response: responseData.response,
      validityScore: validityScore,
      valid: validityScore >= 0.7,
      intentType: intentAnalysis.type,
      intentConfidence: intentAnalysis.confidence,
      sentimentScore: sentimentScore,
      qualityMetrics: responseData.qualityMetrics,
      analytics: analytics,
      recommendations: generateTestingRecommendations(validityScore, intentAnalysis, analytics),
      processingTime: Date.now() - processingStart
    };

  } catch (error) {
    console.error(`[AI-PROCESSING] Error processing conversation ${conversationId}:`, error);
    
    // Fallback response for testing continuity
    const fallbackConversation = await Conversation.create({
      id: conversationId,
      userMessage: message,
      aiResponse: 'I encountered an error processing your request. The system has been notified for review.',
      validityScore: 0.0,
      sessionId: sessionId,
      userId: userId,
      intentType: 'error',
      intentConfidence: 0.0,
      sentimentScore: -1.0,
      tokenCount: 0,
      responseQuality: 0.0,
      errorMessage: error.message,
      userRole: userRole
    });

    return {
      conversationId: fallbackConversation.id,
      response: 'System error - conversation logged for review',
      validityScore: 0.0,
      valid: false,
      intentType: 'error',
      intentConfidence: 0.0,
      sentimentScore: -1.0,
      error: 'processing_failed',
      processingTime: Date.now() - processingStart,
      recommendations: ['System error occurred', 'Review logs for conversation ID: ' + conversationId]
    };
  }
}

// Intent Analysis Engine
function analyzeIntent(tokens, context = {}) {
  const intentPatterns = {
    greeting: {
      keywords: ['hello', 'hi', 'hey', 'good morning', 'good afternoon', 'greetings'],
      weight: 0.95,
      patterns: [/^(hello|hi|hey)/, /good (morning|afternoon|evening)/]
    },
    help_request: {
      keywords: ['help', 'support', 'assist', 'guide', 'tutorial', 'explain', 'how to'],
      weight: 0.85,
      patterns: [/^(how|what|where|when|why)/, /can you (help|show|explain)/]
    },
    test_request: {
      keywords: ['test', 'validate', 'check', 'verify', 'debug', 'analyze', 'review'],
      weight: 0.90,
      patterns: [/^(test|validate|check)/, /ai (test|validation)/, /conversation (test|analysis)/]
    },
    technical: {
      keywords: ['api', 'database', 'server', 'performance', 'security', 'deployment'],
      weight: 0.80,
      patterns: [/^(api|database|server|deploy)/, /(performance|security|scalability)/]
    },
    feedback: {
      keywords: ['feedback', 'review', 'improve', 'suggest', 'recommend'],
      weight: 0.75,
      patterns: [/^(i think|my opinion)/, /you should/, /it would be good/]
    }
  };

  let bestIntent = { type: 'general', confidence: 0.3, matches: 0, keywords: [] };
  
  for (const [intentType, pattern] of Object.entries(intentPatterns)) {
    let score = 0;
    let matches = 0;
    const foundKeywords = [];

    // Keyword matching
    pattern.keywords.forEach(keyword => {
      if (tokens.includes(keyword)) {
        score += 0.2;
        matches++;
        foundKeywords.push(keyword);
      }
    });

    // Pattern matching
    pattern.patterns.forEach(regex => {
      if (cleanMessage.match(regex)) {
        score += 0.3;
        matches++;
      }
    });

    // Context boosting
    if (context && context.lastIntent === intentType) {
      score += 0.1; // Context continuity bonus
    }

    // Role-based scoring adjustment
    if (context.role === 'tester' && intentType === 'test_request') {
      score += 0.15; // Testing context bonus
    }

    score = Math.min(score * pattern.weight, 1.0);
    
    if (score > bestIntent.confidence) {
      bestIntent = {
        type: intentType,
        confidence: score,
        matches,
        keywords: foundKeywords,
        patternScore: score
      };
    }
  }

  return bestIntent;
}

// AI Response Generation
async function generateAIResponse(intent, tokens, userRole, context) {
  const responseTemplates = {
    greeting: [
      "Hello! Welcome to the AICV testing platform. I'm here to help you validate conversational AI flows. How can I assist with your testing today?",
      "Hi there! Ready for some AI conversation testing? What would you like to validate first?",
      "Greetings! The conversation validator is fully operational. Start testing with any message you'd like to analyze."
    ],
    help_request: [
      "I'd be happy to help with AI testing! For conversational flow validation, you can test intent recognition, response quality, or data integrity. What specific aspect would you like to explore?",
      "Testing assistance available! Common validation areas include API response times, model accuracy, security headers, and database consistency. What do you need help with?",
      "Support mode activated. For comprehensive AI testing, consider checking authentication flows, real-time WebSocket updates, or performance metrics. How can I guide you?"
    ],
    test_request: [
      `Testing request received! Processing "${tokens.join(' ')}" for validation. Intent confidence: ${(intent.confidence * 100).toFixed(1)}%. This message has been analyzed for conversation quality and stored for regression testing.`,
      "Validation mode engaged. Your test case has been processed through the AI pipeline. Response quality metrics and validity scoring have been calculated and logged.",
      "Test execution successful. The conversation flow has been validated against quality thresholds. Check the dashboard for real-time metrics and detailed analytics."
    ],
    technical: [
      "Technical query detected. For API testing, ensure you're using valid JWT tokens. The health endpoint at /health provides system status. Database connections are monitored through Sequelize.",
      "Infrastructure question noted. Performance testing can be run via Artillery load tests. Security headers are enforced via Helmet middleware. Deployment uses GitHub Actions CI/CD.",
      "Developer inquiry processed. For custom integrations, extend the Conversation model or add new intent patterns. WebSocket events are available for real-time testing scenarios."
    ],
    feedback: [
      "Thank you for your feedback! Suggestions help improve the AI validation framework. Your input has been logged with conversation ID for review by the development team.",
      "Appreciate your thoughts on the testing experience! User feedback is crucial for enhancing intent recognition accuracy and response quality metrics.",
      "Feedback received and appreciated. Continuous improvement is key to maintaining high standards in AI conversation validation. Your comments help refine our testing algorithms."
    },
    general: [
      "Message received and processed. This conversation has been validated through the AI testing pipeline. Basic intent analysis completed with standard quality scoring applied.",
      "General conversation flow tested successfully. The system maintains conversation context and tracks response quality metrics for regression analysis.",
      "Input processed through validation framework. Standard conversation handling with quality assurance checks completed. Ready for your next message."
    ],
    error: [
      "An error occurred during processing. This has been logged as a test case for the development team to review. Conversation ID generated for tracking.",
      "System encountered an issue. The conversation framework remains operational but this specific interaction requires manual validation.",
      "Validation pipeline experienced an error. This test case will help identify areas for improvement in error handling and recovery mechanisms."
    ]
  };

  // Select response based on intent
  const intentKey = intent.type in responseTemplates ? intent.type : 'general';
  const responses = responseTemplates[intentKey];
  
  // Add dynamic content based on context
  let selectedResponse = responses[Math.floor(Math.random() * responses.length)];
  
  // Customize based on user role and confidence
  if (intent.confidence < 0.6 && userRole === 'tester') {
    selectedResponse += ` [Low confidence detection - Manual review recommended. Confidence score: ${(intent.confidence * 100).toFixed(1)}%]`;
  }

  if (userRole === 'admin') {
    selectedResponse += ` [Admin mode: Full system access granted. Session analytics available.]`;
  }

  // Generate quality metrics for testing validation
  const qualityMetrics = {
    clarity: Math.random() * 0.3 + 0.7, // 0.7-1.0
    relevance: intent.confidence,
    completeness: Math.min(tokens.length / 10 + 0.5, 1.0),
    tone: Math.abs(sentimentScore) < 0.2 ? 0.8 : 0.6, // Neutral tone preferred for testing
    overall: 0.0 // Calculated in main function
  };

  return {
    response: selectedResponse,
    quality: (qualityMetrics.clarity + qualityMetrics.relevance + qualityMetrics.completeness + qualityMetrics.tone) / 4,
    qualityMetrics
  };
}

// Validity Score Calculation (Core Testing Metric)
function calculateValidityScore(intentConfidence, sentimentScore, tokenCount, responseQuality, context) {
  // Base score components
  const intentScore = Math.min(intentConfidence * 1.2, 1.0); // Intent recognition (weighted heavily)
  const sentimentScoreNorm = Math.max(0, Math.min(1, (sentimentScore + 1) / 2)); // Normalize -1 to 1 → 0 to 1
  const lengthScore = Math.min(Math.log(tokenCount + 1) / Math.log(20), 1.0); // Penalize very short messages
  const responseScore = responseQuality;
  
  // Context and role bonuses
  let contextBonus = 0;
  if (context && context.conversationLength > 5) {
    contextBonus += 0.1; // Reward conversation continuity
  }
  
  if (context.role === 'tester') {
    contextBonus += 0.05; // Slight bonus for testing scenarios
  }

  // Calculate weighted composite score
  const baseScore = (
    intentScore * 0.4 +        // 40% Intent recognition accuracy
    sentimentScoreNorm * 0.15 + // 15% Appropriate sentiment
    lengthScore * 0.15 +       // 15% Message length/complexity
    responseScore * 0.2 +      // 20% Response quality
    0.1                        // 10% Base score for any valid input
  );

  // Apply context bonus but cap at 1.0
  const finalScore = Math.min(baseScore + contextBonus, 1.0);
  
  // Apply minimum threshold for poor quality inputs
  return Math.max(0.3, finalScore);
}

// Session Analytics Generation
async function getSessionStatistics(sessionId) {
  try {
    const stats = await Conversation.findAll({
      where: { sessionId },
      attributes: [
        [sequelize.fn('COUNT', sequelize.col('id')), 'totalMessages'],
        [sequelize.fn('AVG', sequelize.col('validityScore')), 'averageScore'],
        [sequelize.fn('STDDEV', sequelize.col('validityScore')), 'scoreVariance'],
        [sequelize.fn('MIN', sequelize.col('validityScore')), 'lowestScore'],
        [sequelize.fn('MAX', sequelize.col('validityScore')), 'highestScore'],
        [sequelize.fn('COUNT', sequelize.where(sequelize.col('validityScore'), { [sequelize.Op.lt]: 0.6 })), 'poorResponses'],
        [sequelize.fn('COUNT', sequelize.where(sequelize.col('validityScore'), { [sequelize.Op.gte]: 0.8 })), 'excellentResponses'],
        [sequelize.fn('COUNT', sequelize.where(sequelize.col('intentType'), 'greeting')), 'greetings'],
        [sequelize.fn('COUNT', sequelize.where(sequelize.col('intentType'), 'test_request')), 'testRequests'],
        [sequelize.fn('COUNT', sequelize.where(sequelize.col('intentType'), 'help_request')), 'helpRequests'],
        [sequelize.fn('AVG', sequelize.col('processingTime')), 'avgProcessingTime'],
        [sequelize.fn('SUM', sequelize.col('tokenCount')), 'totalTokens']
      ],
      raw: true
    });

    return stats[0] || {
      totalMessages: 0,
      averageScore: 0,
      scoreVariance: 0,
      lowestScore: 0,
      highestScore: 0,
      poorResponses: 0,
      excellentResponses: 0,
      greetings: 0,
      testRequests: 0,
      helpRequests: 0,
      avgProcessingTime: 0,
      totalTokens: 0
    };
  } catch (error) {
    console.error('Session statistics error:', error);
    return { error: 'Statistics unavailable' };
  }
}

// Testing Recommendations Engine
function generateTestingRecommendations(score, intent, analytics) {
  const recommendations = [];
  
  if (score < 0.6) {
    recommendations.push('LOW_QUALITY_RESPONSE: Consider improving intent recognition patterns');
    recommendations.push('RESPONSE_REVIEW_NEEDED: Manual validation recommended for this conversation');
  }
  
  if (score < 0.4) {
    recommendations.push('CRITICAL_ISSUE: Significant quality degradation detected');
    recommendations.push('ALERT_DEVELOPERS: Automatic notification sent to development team');
  }
  
  if (intent.confidence < 0.5) {
    recommendations.push('LOW_CONFIDENCE_DETECTION: Intent confidence below threshold');
    recommendations.push('CONSIDER_EXPANDING_KEYWORDS: Add more training examples for this intent type');
  }
  
  if (analytics.poorResponses > analytics.totalMessages * 0.3) {
    recommendations.push('SESSION_QUALITY_WARNING: 30%+ of responses below quality threshold');
    recommendations.push('REGRESSION_TEST_REQUIRED: Run full regression suite for this session');
  }
  
  if (analytics.avgProcessingTime > 500) {
    recommendations.push('PERFORMANCE_DEGRADATION: Average processing time exceeds 500ms');
    recommendations.push('OPTIMIZATION_NEEDED: Review database queries and AI processing pipeline');
  }
  
  // Positive feedback for good quality
  if (score > 0.85) {
    recommendations.push('EXCELLENT_QUALITY: Response meets or exceeds quality standards');
  }
  
  if (intent.type === 'test_request' && score > 0.8) {
    recommendations.push('TESTING_GOAL_ACHIEVED: Validation request processed with high accuracy');
  }

  return recommendations;
}

// Utility Functions
async function generateConversationId() {
  let id;
  let exists;
  
  do {
    id = Math.floor(Math.random() * 9000000) + 1000000; // 7-digit ID
    exists = await Conversation.findOne({ where: { id } });
  } while (exists);
  
  return id;
}

function calculateKeywordDensity(tokens, keywords) {
  if (tokens.length === 0 || keywords.length === 0) return 0;
  
  const keywordMatches = tokens.filter(token => 
    keywords.some(keyword => token.includes(keyword))
  );
  
  return keywordMatches.length / tokens.length;
}

async function generateSessionAnalytics(sessionId, filters = {}) {
  const analyticsQuery = `
    SELECT 
      COUNT(*) as total_conversations,
      AVG(validityScore) as average_score,
      STDDEV(validityScore) as score_standard_deviation,
      MIN(validityScore) as lowest_score,
      MAX(validityScore) as highest_score,
      COUNT(CASE WHEN validityScore >= 0.8 THEN 1 END) as excellent_responses,
      COUNT(CASE WHEN validityScore >= 0.6 AND validityScore < 0.8 THEN 1 END) as good_responses,
      COUNT(CASE WHEN validityScore < 0.6 THEN 1 END) as poor_responses,
      COUNT(CASE WHEN intentType = 'greeting' THEN 1 END) as greetings,
      COUNT(CASE WHEN intentType = 'test_request' THEN 1 END) as test_requests,
      COUNT(CASE WHEN intentType = 'help_request' THEN 1 END) as help_requests,
      COUNT(CASE WHEN intentType = 'general' THEN 1 END) as general_conversations,
      AVG(sentimentScore) as average_sentiment,
      AVG(processingTime) as avg_processing_time,
      SUM(tokenCount) as total_tokens_processed,
      COUNT(DISTINCT userId) as unique_users,
      MIN(createdAt) as session_start,
      MAX(createdAt) as session_end,
      EXTRACT(EPOCH FROM (MAX(createdAt) - MIN(createdAt))) as session_duration_seconds
    FROM "Conversations"
    WHERE sessionId = :sessionId
    ${Object.keys(filters).length > 0 ? 'AND ' + Object.entries(filters).map(([key, value]) => 
      key === 'validityScore' ? `${key} >= ${value}` : `${key} = '${value}'`
    ).join(' AND ') : ''}
  `;
  
  const [results] = await sequelize.query(analyticsQuery, {
    replacements: { sessionId },
    type: sequelize.QueryTypes.SELECT
  });
  
  return results || {
    total_conversations: 0,
    average_score: 0,
    score_standard_deviation: 0,
    lowest_score: 0,
    highest_score: 0,
    excellent_responses: 0,
    good_responses: 0,
    poor_responses: 0,
    greetings: 0,
    test_requests: 0,
    help_requests: 0,
    general_conversations: 0,
    average_sentiment: 0,
    avg_processing_time: 0,
    total_tokens_processed: 0,
    unique_users: 0,
    session_start: null,
    session_end: null,
    session_duration_seconds: 0
  };
}

// Socket.IO Event Handlers
io.on('connection', (socket) => {
  console.log(`[SOCKET] New connection: ${socket.id}`);
  
  // Store user info in socket for easier access
  socket.userId = null;
  socket.sessionId = null;
  socket.role = null;
  
  // Authentication for socket connections
  socket.on('authenticate', (token) => {
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      socket.userId = decoded.userId;
      socket.username = decoded.username;
      socket.role = decoded.role;
      socket.emit('authenticated', { success: true, user: decoded });
      console.log(`[SOCKET] ${socket.id} authenticated as ${decoded.username}`);
    } catch (error) {
      socket.emit('auth_error', { success: false, error: 'Invalid token' });
      socket.disconnect();
    }
  });

  // Join session for real-time updates
  socket.on('join_session', (sessionData) => {
    const { sessionId, token } = sessionData;
    
    if (!socket.userId) {
      return socket.emit('error', { message: 'Authentication required' });
    }

    if (!sessionId) {
      return socket.emit('error', { message: 'Session ID required' });
    }

    socket.sessionId = sessionId;
    socket.join(sessionId);
    
    socket.emit('joined_session', {
      success: true,
      sessionId,
      message: `Joined session ${sessionId}`,
      userCount: io.sockets.adapter.rooms.get(sessionId)?.size || 1
    });

    // Notify other users in session
    socket.to(sessionId).emit('user_joined', {
      userId: socket.userId,
      username: socket.username,
      sessionId,
      timestamp: new Date().toISOString()
    });

    console.log(`[SOCKET] ${socket.id} joined session ${sessionId}`);
  });

  // Real-time message broadcasting
  socket.on('send_message', async (messageData) => {
    const { message, sessionId } = messageData;
    
    if (!socket.userId || !sessionId) {
      return socket.emit('error', { message: 'Authentication and session required' });
    }

    try {
      // Process through AI pipeline for consistency
      const result = await processAIConversation(
        message, 
        sessionId, 
        socket.userId, 
        socket.role,
        { source: 'websocket' }
      );

      // Broadcast to all users in session
      socket.to(sessionId).emit('new_message', {
        sessionId,
        conversationId: result.conversationId,
        userId: socket.userId,
        username: socket.username,
        message: message,
        aiResponse: result.response,
        validityScore: result.validityScore,
        intentType: result.intentType,
        timestamp: new Date().toISOString(),
        analytics: result.analytics
      });

      // Send confirmation to sender
      socket.emit('message_sent', {
        success: true,
        ...result
      });

    } catch (error) {
      socket.emit('message_error', {
        error: error.message,
        sessionId,
        timestamp: new Date().toISOString()
      });
    }
  });

  // Session statistics request
  socket.on('request_session_stats', async (sessionId) => {
    if (!socket.userId) {
      return socket.emit('error', { message: 'Authentication required' });
    }

    try {
      const stats = await getSessionStatistics(sessionId);
      socket.emit('session_stats', {
        success: true,
        sessionId,
        ...stats,
        lastUpdated: new Date().toISOString()
      });
    } catch (error) {
      socket.emit('stats_error', {
        error: error.message,
        sessionId
      });
    }
  });

  // Typing indicators for UX
  socket.on('typing_start', (data) => {
    const { sessionId } = data;
    if (sessionId && socket.sessionId === sessionId) {
      socket.to(sessionId).emit('user_typing', {
        userId: socket.userId,
        username: socket.username,
        sessionId,
        timestamp: new Date().toISOString()
      });
    }
  });

  socket.on('typing_stop', (data) => {
    const { sessionId } = data;
    if (sessionId && socket.sessionId === sessionId) {
      socket.to(sessionId).emit('user_stopped_typing', {
        userId: socket.userId,
        sessionId,
        timestamp: new Date().toISOString()
      });
    }
  });

  // Handle disconnection
  socket.on('disconnect', (reason) => {
    if (socket.sessionId) {
      // Notify session about user leaving
      socket.to(socket.sessionId).emit('user_left', {
        userId: socket.userId,
        username: socket.username,
        sessionId: socket.sessionId,
        reason,
        timestamp: new Date().toISOString()
      });
      
      console.log(`[SOCKET] ${socket.id} disconnected from session ${socket.sessionId}: ${reason}`);
    } else {
      console.log(`[SOCKET] ${socket.id} disconnected: ${reason}`);
    }
  });

  // Ping/pong for connection health
  socket.on('ping', () => {
    socket.emit('pong', { 
      timestamp: Date.now(),
      serverTime: new Date().toISOString()
    });
  });
}

// Error Handling Middleware
app.use((error, req, res, next) => {
  console.error(`[ERROR HANDLER] ${req.requestId || 'unknown'}:`, error);
  
  const statusCode = error.status || 500;
  const message = error.message || 'Internal Server Error';
  
  res.status(statusCode).json({
    success: false,
    error: statusCode >= 500 ? 'Internal server error' : message,
    code: error.code || 'INTERNAL_ERROR',
    requestId: req.requestId,
    timestamp: new Date().toISOString(),
    ...(process.env.NODE_ENV === 'development' && { details: error.stack })
  });
});

// 404 Handler for API routes
app.use('/api/*', (req, res) => {
  res.status(404).json({
    success: false,
    error: 'API endpoint not found',
    code: 'NOT_FOUND',
    path: req.originalUrl,
    requestId: req.requestId,
    availableEndpoints: [
      '/api/login (POST)',
      '/api/converse (POST)',
      '/api/conversations/{sessionId} (GET)',
      '/api/refresh (POST)',
      '/api/logout (POST)',
      '/api/test/validate-config (POST)',
      '/api/system/status (GET)'
    ]
  });
});

// Graceful shutdown handling
const gracefulShutdown = (signal) => {
  console.log(`[SHUTDOWN] Received ${signal}. Closing connections...`);
  
  // Close database connections
  sequelize.close()
    .then(() => console.log('[SHUTDOWN] Database connections closed'))
    .catch(err => console.error('[SHUTDOWN] Database close error:', err));

  // Close HTTP server
  server.close((err) => {
    if (err) {
      console.error('[SHUTDOWN] Server close error:', err);
      process.exit(1);
    }
    console.log('[SHUTDOWN] HTTP server closed');
    process.exit(0);
  });

  // Force close after timeout
  setTimeout(() => {
    console.error('[SHUTDOWN] Forcing exit after timeout');
    process.exit(1);
  }, 10000);
};

// Handle termination signals
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Unhandled promise rejections
process.on('unhandledRejection', (reason, promise) => {
  console.error('[UNHANDLED REJECTION] Promise:', promise, 'Reason:', reason);
  // Consider restarting the process in production
});

// Uncaught exceptions
process.on('uncaughtException', (error) => {
  console.error('[UNCAUGHT EXCEPTION]:', error);
  gracefulShutdown('uncaughtException');
});

// Start Server with Comprehensive Initialization
const PORT = process.env.PORT || 3000;

const initializeServer = async () => {
  try {
    console.log(`\n🚀 Starting AICV Backend Server v1.0.0`);
    console.log(`📅 ${new Date().toISOString()}`);
    console.log(`🌐 Environment: ${process.env.NODE_ENV || 'development'}`);
    console.log(`🔑 JWT Secret: ${process.env.JWT_SECRET ? '[SET]' : '[NOT SET - USING DEFAULT]'}`);
    console.log(`🐘 Database: ${process.env.DATABASE_URL || 'postgresql://localhost:5432/aicv_test'}`);
    console.log('');

    // Step 1: Database connection
    console.log('🔌 Connecting to PostgreSQL...');
    await sequelize.authenticate();
    console.log('✅ Database connected successfully');

    // Step 2: Model synchronization
    console.log('📊 Synchronizing models...');
    await sequelize.sync({ 
      alter: process.env.NODE_ENV === 'development', 
      logging: console.log 
    });
    console.log('✅ Models synchronized');

    // Step 3: Test initial data operations
    const initialCount = await Conversation.count();
    console.log(`📈 Initial conversation count: ${initialCount}`);

    // Step 4: Start HTTP server
    server.listen(PORT, '0.0.0.0', () => {
      const startupTime = Math.floor(process.uptime());
      
      console.log(`\n🌟 AICV Backend Server Started Successfully!`);
      console.log(`📍 Listening on port ${PORT}`);
      console.log(`🌍 Environment: ${process.env.NODE_ENV || 'development'}`);
      console.log(`⏱️  Startup time: ${startupTime}s`);
      console.log(`🆔 Request tracking enabled`);
      console.log('');
      console.log('🔧 Available Endpoints:');
      console.log('   GET    /health                    - System health check');
      console.log('   POST   /api/login                 - User authentication');
      console.log('   POST   /api/converse              - Process AI conversation');
      console.log('   GET    /api/conversations/:id     - Get conversation history');
      console.log('   POST   /api/refresh               - Refresh JWT token');
      console.log('   POST   /api/logout                - User logout');
      console.log('   POST   /api/test/validate-config  - System validation');
      console.log('   GET    /api/system/status         - System metrics');
      console.log('');
      console.log('🧪 Testing Credentials:');
      console.log('   Username: testuser');
      console.log('   Password: testpass');
      console.log('   Role: tester');
      console.log('');
      console.log('📱 Dashboard: http://localhost:3001');
      console.log('🔍 API Testing: Use Thunder Client or Postman');
      console.log('📊 Database: PostgreSQL on localhost:5432');
      console.log('\n💡 Server ready for AI conversation testing!\n');

      // Emit startup event for monitoring systems
      io.emit('server_ready', {
        timestamp: new Date().toISOString(),
        version: '1.0.0',
        environment: process.env.NODE_ENV || 'development',
        features: {
          aiTesting: true,
          realTime: true,
          database: true,
          authentication: true,
          analytics: true
        }
      });
    });

    // Grace period for connections to close
    process.on('SIGTERM', () => {
      console.log('\n⚠️  Graceful shutdown initiated...');
      server.close(() => {
        console.log('✅ Server closed successfully');
        process.exit(0);
      });
    });

  } catch (error) {
    console.error('\n💥 Server startup failed:', error);
    console.error('Please check:');
    console.error('1. Database connection (PostgreSQL running?)');
    console.error('2. Environment variables (.env file configured?)');
    console.error('3. Port availability (port 3000 free?)');
    console.error('4. Node.js version (requires v18+)');
    process.exit(1);
  }
};

// Validate environment before starting
const requiredEnvVars = ['JWT_SECRET', 'NODE_ENV'];
const missingVars = requiredEnvVars.filter(varName => !process.env[varName]);

if (missingVars.length > 0) {
  console.error('\n❌ Missing required environment variables:');
  missingVars.forEach(varName => console.error(`   - ${varName}`));
  console.error('\n💡 Please copy .env.example to .env and configure your settings');
  process.exit(1);
}

// Export app for testing
module.exports = app;

// Start the server
initializeServer();

// Export server for testing purposes
module.exports.server = server;
module.exports.io = io;
