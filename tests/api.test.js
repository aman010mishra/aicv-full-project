const request = require('supertest');
const chai = require('chai');
const chaiAsPromised = require('chai-as-promised');
const app = require('../backend/server');
const { sequelize, Conversation } = require('../backend/models/conversation');
const jwt = require('jsonwebtoken');

chai.use(chaiAsPromised);
const { expect, assert } = chai;

// Clear database before tests
beforeEach(async () => {
  await Conversation.destroy({ where: {} });
  await sequelize.sync({ force: true }); // Reset tables for clean state
});

// Generate test token
const generateToken = (userId = 1, role = 'tester') => {
  return jwt.sign({ userId, username: 'testuser', role }, 'secret', { expiresIn: '1h' });
};

describe('AICV API Integration Tests', () => {
  let validToken;
  
  before(() => {
    validToken = generateToken();
  });
  
  describe('Authentication Tests', () => {
    it('should authenticate valid user credentials', async () => {
      const response = await request(app)
        .post('/api/login')
        .send({ username: 'testuser', password: 'testpass' })
        .set('Content-Type', 'application/json')
        .expect(200);
      
      expect(response.body).to.have.property('success', true);
      expect(response.body).to.have.property('token');
      expect(response.body.user).to.have.property('username', 'testuser');
      expect(response.body.user).to.have.property('role', 'tester');
      
      // Verify token is valid
      const decoded = jwt.verify(response.body.token, 'secret');
      expect(decoded).to.have.property('username', 'testuser');
    }).timeout(5000);
    
    it('should reject invalid credentials', async () => {
      const response = await request(app)
        .post('/api/login')
        .send({ username: 'wrong', password: 'wrong' })
        .set('Content-Type', 'application/json')
        .expect(401);
      
      expect(response.body).to.have.property('success', false);
      expect(response.body).to.have.property('error', 'Invalid credentials');
    });
    
    it('should reject missing credentials', async () => {
      const response = await request(app)
        .post('/api/login')
        .send({})
        .set('Content-Type', 'application/json')
        .expect(400);
      
      expect(response.body).to.have.property('error');
    });
  });
  
  describe('Conversation API Tests', () => {
    it('should process valid conversation with proper authentication', async () => {
      const response = await request(app)
        .post('/api/converse')
        .set('Authorization', `Bearer ${validToken}`)
        .send({ 
          message: 'hello world test conversation', 
          sessionId: 'test-session-001' 
        })
        .set('Content-Type', 'application/json')
        .expect(200);
      
      expect(response.body).to.have.property('success', true);
      expect(response.body).to.have.property('response').that.is.a('string').and.length.gt(0);
      expect(response.body).to.have.property('validityScore').that.is.a('number');
      expect(response.body.validityScore).to.be.at.least(0.3).and.at.most(1.0);
      expect(response.body).to.have.property('valid', response.body.validityScore > 0.7);
      expect(response.body).to.have.property('conversationId').that.is.a('number');
      expect(response.body).to.have.property('intentType');
      expect(response.body.metrics).to.have.property('tokenCount').that.is.a('number');
      expect(response.body.metrics).to.have.property('sentiment').that.is.a('number');
    }).timeout(10000);
    
    it('should validate different intent types correctly', async function() {
      const testCases = [
        { message: 'hello how are you', expectedIntent: 'greeting', minScore: 0.8 },
        { message: 'test my ai validation', expectedIntent: 'test_request', minScore: 0.7 },
        { message: 'can you help me', expectedIntent: 'help_request', minScore: 0.7 },
        { message: 'random gibberish text', expectedIntent: 'general', minScore: 0.5 }
      ];
      
      for (const testCase of testCases) {
        const response = await request(app)
          .post('/api/converse')
          .set('Authorization', `Bearer ${validToken}`)
          .send({ 
            message: testCase.message, 
            sessionId: `intent-test-${Date.now()}` 
          })
          .set('Content-Type', 'application/json')
          .expect(200);
        
        expect(response.body.intentType).to.equal(testCase.expectedIntent);
        expect(response.body.validityScore).to.be.at.least(testCase.minScore);
      }
    });
    
    it('should reject unauthorized requests', async () => {
      const response = await request(app)
        .post('/api/converse')
        .send({ message: 'unauthorized test', sessionId: 'test' })
        .set('Content-Type', 'application/json')
        .expect(401);
      
      expect(response.body).to.have.property('error', 'Access token required');
    });
    
    it('should handle invalid tokens', async () => {
      const response = await request(app)
        .post('/api/converse')
        .set('Authorization', 'Bearer invalid.token.here')
        .send({ message: 'invalid token test', sessionId: 'test' })
        .set('Content-Type', 'application/json')
        .expect(403);
      
      expect(response.body).to.have.property('error', 'Invalid token');
    });
    
    it('should enforce message validation rules', async () => {
      // Empty message
      let response = await request(app)
        .post('/api/converse')
        .set('Authorization', `Bearer ${validToken}`)
        .send({ message: '', sessionId: 'test' })
        .set('Content-Type', 'application/json')
        .expect(400);
      
      expect(response.body).to.have.property('error', 'Message required');
      expect(response.body.validityScore).to.equal(0.0);
      
      // Too long message
      const longMessage = 'a'.repeat(1001);
      response = await request(app)
        .post('/api/converse')
        .set('Authorization', `Bearer ${validToken}`)
        .send({ message: longMessage, sessionId: 'test' })
        .set('Content-Type', 'application/json')
        .expect(400);
      
      expect(response.body).to.have.property('error', 'Message too long (max 1000 characters)');
    });
    
    it('should handle rate limiting', async function() {
      // Send 11 requests quickly to trigger rate limit (10 per minute)
      const requests = [];
      for (let i = 0; i < 11; i++) {
        requests.push(
          request(app)
            .post('/api/converse')
            .set('Authorization', `Bearer ${validToken}`)
            .send({ message: `rate limit test ${i}`, sessionId: 'rate-test' })
            .set('Content-Type', 'application/json')
        );
      }
      
      const responses = await Promise.all(requests);
      
      // First 10 should succeed, 11th should be rate limited
      for (let i = 0; i < 10; i++) {
        expect(responses[i].status).to.equal(200);
        expect(responses[i].body.success).to.be.true;
      }
      
      expect(responses[10].status).to.equal(429);
      expect(responses[10].body).to.have.property('error', 'Rate limit exceeded');
    }).timeout(15000);
  });
  
  describe('Conversation History Tests', () => {
    beforeEach(async () => {
      // Create test conversations
      await Promise.all([
        Conversation.create({
          userMessage: 'history test 1',
          aiResponse: 'response 1',
          validityScore: 0.85,
          sessionId: 'history-session',
          intentType: 'test_request'
        }),
        Conversation.create({
          userMessage: 'history test 2',
          aiResponse: 'response 2',
          validityScore: 0.92,
          sessionId: 'history-session',
          intentType: 'greeting'
        }),
        Conversation.create({
          userMessage: 'other session',
          aiResponse: 'other response',
          validityScore: 0.75,
          sessionId: 'other-session',
          intentType: 'general'
        })
      ]);
    });
    
    it('should retrieve conversation history with pagination', async () => {
      const response = await request(app)
        .get('/api/conversations/history-session')
        .set('Authorization', `Bearer ${validToken}`)
        .expect(200);
      
      expect(response.body.conversations).to.be.an('array').with.lengthOf(2);
      expect(response.body.count).to.equal(2);
      expect(response.body.conversations[0]).to.have.property('userMessage');
      expect(response.body.conversations[0]).to.have.property('validityScore');
      expect(response.body.conversations[0]).to.have.property('intentType');
      expect(response.body.conversations[0]).to.have.property('sentimentScore');
    });
    
    it('should filter conversations by minimum score', async () => {
      const response = await request(app)
        .get('/api/conversations/history-session?minScore=0.8')
        .set('Authorization', `Bearer ${validToken}`)
        .expect(200);
      
      expect(response.body.conversations).to.be.an('array').with.lengthOf(1); // Only score 0.92 passes
      expect(response.body.conversations[0].validityScore).to.be.above(0.8);
    });
    
    it('should return proper session statistics', async () => {
      const response = await request(app)
        .get('/api/conversations/history-session')
        .set('Authorization', `Bearer ${validToken}`)
        .expect(200);
      
      expect(response.body.stats).to.have.property('total', 2);
      expect(response.body.stats.avgScore).to.be.a('number').and.closeTo(0.885, 0.01);
      expect(response.body.stats.validCount).to.equal(2); // Both > 0.7
      expect(response.body.stats.greetings).to.equal(1);
      expect(response.body.stats.testRequests).to.equal(1);
    });
  });
  
  describe('Health and Configuration Tests', () => {
    it('should return healthy status on health check', async () => {
      const response = await request(app)
        .get('/health')
        .expect(200);
      
      expect(response.body).to.have.property('status', 'healthy');
      expect(response.body).to.have.property('database', 'connected');
      expect(response.body).to.have.property('conversations').that.is.a('number');
      expect(response.body).to.have.property('uptime').that.is.a('number').and.above(0);
    });
    
    it('should validate server configuration', async () => {
      const response = await request(app)
        .post('/api/test/validate-config')
        .set('Authorization', `Bearer ${validToken}`)
        .expect(200);
      
      expect(response.body).to.have.property('status', 'validation passed');
      expect(response.body).to.have.property('database', 'connected');
      expect(response.body).to.have.property('model', 'functional');
      expect(response.body.aiPipeline).to.be.true;
      expect(response.body.score).to.be.a('number').and.above(0.5);
    });
  });
  
  describe('Error Handling Tests', () => {
    it('should handle database connection errors gracefully', async function() {
      // Temporarily break database connection for testing
      const originalQuery = sequelize.query;
      sequelize.query = () => Promise.reject(new Error('Database connection failed'));
      
      try {
        const response = await request(app)
          .get('/health')
          .expect(503);
        
        expect(response.body).to.have.property('status', 'unhealthy');
        expect(response.body).to.have.property('error').that.includes('Database');
      } finally {
        sequelize.query = originalQuery; // Restore original
      }
    }).timeout(5000);
    
    it('should return 404 for unknown endpoints', async () => {
      const response = await request(app)
        .get('/api/unknown-endpoint')
        .set('Authorization', `Bearer ${validToken}`)
        .expect(404);
      
      expect(response.body).to.have.property('error', 'Endpoint not found');
      expect(response.body).to.have.property('path', '/api/unknown-endpoint');
    });
  });
});

describe('Performance and Load Tests', () => {
  it('should handle concurrent requests without crashing', async function() {
    // Create 20 concurrent conversation requests
    const requests = Array.from({ length: 20 }, (_, i) => 
      request(app)
        .post('/api/converse')
        .set('Authorization', `Bearer ${generateToken()}`)
        .send({ 
          message: `concurrent test message ${i}`, 
          sessionId: `load-test-${i}` 
        })
        .set('Content-Type', 'application/json')
    );
    
    const responses = await Promise.all(requests);
    
    // All requests should succeed
    responses.forEach((response, index) => {
      expect(response.status).to.equal(200, `Request ${index} failed`);
      expect(response.body.success).to.be.true;
      expect(response.body.validityScore).to.be.a('number').and.within(0.3, 1.0);
    });
    
    console.log(`[Load Test] Successfully processed ${responses.length} concurrent requests`);
  }).timeout(30000);
});

after(async () => {
  await sequelize.close();
  console.log('[AICV Tests] Database connection closed');
});
