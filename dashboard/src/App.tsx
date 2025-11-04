import React, { useState, useEffect, useCallback, useRef } from 'react';
import io, { Socket } from 'socket.io-client';
import axios from 'axios';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  Title,
  Tooltip,
  Legend,
} from 'chart.js';
import { Line, Bar } from 'react-chartjs-2';

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  Title,
  Tooltip,
  Legend
);

interface Message {
  id: number;
  user: string;
  ai: string;
  score: number;
  timestamp: string;
  intent: string;
  sentiment: number;
}

interface Metrics {
  avgScore: number;
  total: number;
  validCount: number;
  greetings: number;
  testRequests: number;
}

interface AuthResponse {
  success: boolean;
  token?: string;
  user?: { id: number; username: string; role: string };
  error?: string;
}

const API_BASE = process.env.REACT_APP_API_URL || 'http://localhost:3000/api';

const App: React.FC = () => {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [token, setToken] = useState<string>('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [sessionId, setSessionId] = useState(`session-${Date.now()}`);
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<'connecting' | 'connected' | 'disconnected'>('disconnected');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const [chartTimeRange, setChartTimeRange] = useState<'1h' | '6h' | '24h'>('1h');
  
  // Chart data configuration
  const lineChartData = {
    labels: messages.map((_, index) => {
      const date = new Date(messages[index]?.timestamp || Date.now());
      return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }),
    datasets: [
      {
        label: 'Validity Score',
        data: messages.map(m => m.score),
        borderColor: 'rgb(75, 192, 192)',
        backgroundColor: 'rgba(75, 192, 192, 0.2)',
        tension: 0.4,
        fill: true
      },
      {
        label: 'Sentiment Score',
        data: messages.map(m => m.sentiment || 0),
        borderColor: 'rgb(255, 99, 132)',
        backgroundColor: 'rgba(255, 99, 132, 0.2)',
        tension: 0.4
      }
    ]
  };
  
  const barChartData = metrics ? {
    labels: ['Total', 'Valid (>0.7)', 'Greetings', 'Test Requests'],
    datasets: [
      {
        label: 'Count',
        data: [metrics.total, metrics.validCount, metrics.greetings, metrics.testRequests],
        backgroundColor: [
          'rgba(54, 162, 235, 0.8)',
          'rgba(75, 192, 192, 0.8)',
          'rgba(255, 206, 86, 0.8)',
          'rgba(153, 102, 255, 0.8)'
        ]
      }
    ]
  } : { labels: [], datasets: [] };
  
  const lineOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { position: 'top' as const },
      title: {
        display: true,
        text: `AI Response Quality - Last ${chartTimeRange}`
      }
    },
    scales: {
      y: {
        min: 0,
        max: 1,
        title: { display: true, text: 'Score' }
      },
      x: {
        title: { display: true, text: 'Time' }
      }
    }
  };
  
  const barOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      title: { display: true, text: 'Session Metrics' }
    },
    scales: {
      y: { beginAtZero: true, title: { display: true, text: 'Count' } }
    }
  };
  
  // Scroll to bottom of messages
  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);
  
  useEffect(() => {
    scrollToBottom();
  }, [messages, scrollToBottom]);
  
  // Initialize socket connection
  useEffect(() => {
    const newSocket = io('http://localhost:3000', {
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 5
    });
    
    newSocket.on('connect', () => {
      console.log('[Dashboard] Connected to server:', newSocket.id);
      setConnectionStatus('connected');
      setSocket(newSocket);
      
      // Join current session
      newSocket.emit('join_session', sessionId);
      
      // Listen for real-time messages
      newSocket.on('ai_response', (data) => {
        console.log('[Dashboard] Received AI response:', data);
        setMessages(prev => [
          ...prev,
          {
            id: Date.now(),
            user: input,
            ai: data.response,
            score: data.validityScore,
            timestamp: data.timestamp,
            intent: data.intentType,
            sentiment: data.metrics?.sentiment || 0
          }
        ]);
        setIsLoading(false);
      });
      
      newSocket.on('server_status', (status) => {
        console.log('[Dashboard] Server status:', status);
      });
      
      newSocket.on('disconnect', () => {
        setConnectionStatus('disconnected');
      });
    });
    
    newSocket.on('connect_error', (error) => {
      console.error('[Dashboard] Connection error:', error);
      setConnectionStatus('disconnected');
    });
    
    return () => {
      newSocket.close();
    };
  }, [token, sessionId, input]);
  
  // Authentication handler
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    
    try {
      const response = await axios.post<AuthResponse>('/api/login', {
        username,
        password
      }, {
        headers: { 'Content-Type': 'application/json' }
      });
      
      if (response.data.success && response.data.token) {
        localStorage.setItem('token', response.data.token);
        localStorage.setItem('user', JSON.stringify(response.data.user));
        setToken(response.data.token);
        setIsAuthenticated(true);
        setIsLoading(false);
        console.log('[Dashboard] Authentication successful');
      } else {
        alert('Login failed: ' + (response.data.error || 'Unknown error'));
        setIsLoading(false);
      }
    } catch (error) {
      console.error('[Dashboard] Login error:', error);
      alert('Login failed. Check credentials.');
      setIsLoading(false);
    }
  };
  
  // Send message handler
  const sendMessage = async () => {
    if (!input.trim() || !isAuthenticated || isLoading) return;
    
    setIsLoading(true);
    const messageData = input.trim();
    setInput('');
    
    try {
      const headers = {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      };
      
      const response = await axios.post('/api/converse', {
        message: messageData,
        sessionId
      }, { headers });
      
      if (response.data.success) {
        console.log('[Dashboard] Message sent:', response.data);
        // Socket will handle the response display
      } else {
        console.error('[Dashboard] API error:', response.data);
        setMessages(prev => [...prev, {
          id: Date.now(),
          user: messageData,
          ai: 'Error: ' + response.data.error,
          score: 0,
          timestamp: new Date().toISOString(),
          intent: 'error',
          sentiment: -1
        }]);
      }
    } catch (error: any) {
      console.error('[Dashboard] Send message error:', error);
      setMessages(prev => [...prev, {
        id: Date.now(),
        user: messageData,
        ai: 'Network error. Please try again.',
        score: 0,
        timestamp: new Date().toISOString(),
        intent: 'network_error',
        sentiment: -1
      }]);
    }
    
    setIsLoading(false);
  };
  
  // Get session metrics
  const fetchMetrics = useCallback(async () => {
    if (!isAuthenticated || !sessionId) return;
    
    try {
      const response = await axios.get(`/api/conversations/${sessionId}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      
      if (response.data.stats) {
        setMetrics(response.data.stats);
      }
    } catch (error) {
      console.error('[Dashboard] Metrics fetch error:', error);
    }
  }, [isAuthenticated, sessionId, token]);
  
  useEffect(() => {
    if (isAuthenticated) {
      fetchMetrics();
      const interval = setInterval(fetchMetrics, 30000); // Refresh every 30s
      return () => clearInterval(interval);
    }
  }, [isAuthenticated, fetchMetrics]);
  
  // New session handler
  const startNewSession = () => {
    const newSessionId = `session-${Date.now()}`;
    setSessionId(newSessionId);
    setMessages([]);
    if (socket) {
      socket.emit('join_session', newSessionId);
    }
    console.log('[Dashboard] New session started:', newSessionId);
  };
  
  if (!isAuthenticated) {
    return (
      <div style={{ 
        display: 'flex', 
        justifyContent: 'center', 
        alignItems: 'center', 
        minHeight: '100vh',
        backgroundColor: '#f5f5f5'
      }}>
        <div style={{ 
          padding: '40px', 
          background: 'white', 
          borderRadius: '8px', 
          boxShadow: '0 2px 10px rgba(0,0,0,0.1)',
          width: '300px'
        }}>
          <h2 style={{ textAlign: 'center', marginBottom: '20px' }}>
            AICV Dashboard - Login
          </h2>
          <form onSubmit={handleLogin}>
            <div style={{ marginBottom: '15px' }}>
              <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold' }}>
                Username:
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="testuser"
                required
                style={{ width: '100%', padding: '8px', border: '1px solid #ddd', borderRadius: '4px' }}
              />
            </div>
            <div style={{ marginBottom: '20px' }}>
              <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold' }}>
                Password:
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="testpass"
                required
                style={{ width: '100%', padding: '8px', border: '1px solid #ddd', borderRadius: '4px' }}
              />
            </div>
            <button
              type="submit"
              disabled={isLoading}
              style={{
                width: '100%',
                padding: '12px',
                backgroundColor: '#007bff',
                color: 'white',
                border: 'none',
                borderRadius: '4px',
                cursor: isLoading ? 'not-allowed' : 'pointer',
                opacity: isLoading ? 0.6 : 1
              }}
            >
              {isLoading ? 'Logging in...' : 'Login'}
            </button>
          </form>
          <p style={{ textAlign: 'center', marginTop: '15px', fontSize: '14px', color: '#666' }}>
            Test credentials: username: <strong>testuser</strong>, password: <strong>testpass</strong>
          </p>
        </div>
      </div>
    );
  }
  
  return (
    <div style={{ 
      padding: '20px', 
      maxWidth: '1200px', 
      margin: '0 auto',
      backgroundColor: '#f8f9fa'
    }}>
      <div style={{ 
        display: 'flex', 
        justifyContent: 'space-between', 
        alignItems: 'center',
        marginBottom: '20px',
        padding: '15px',
        backgroundColor: 'white',
        borderRadius: '8px',
        boxShadow: '0 1px 3px rgba(0,0,0,0.1)'
      }}>
        <h1 style={{ margin: 0, color: '#333' }}>
          AI Conversation Validator Dashboard
        </h1>
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
          <span style={{ 
            padding: '4px 8px', 
            borderRadius: '4px',
            backgroundColor: connectionStatus === 'connected' ? '#d4edda' : '#f8d7da',
            color: connectionStatus === 'connected' ? '#155724' : '#721c24'
          }}>
            {connectionStatus === 'connected' ? '🟢 Connected' : '🔴 Disconnected'}
          </span>
          <button
            onClick={startNewSession}
            style={{
              padding: '6px 12px',
              backgroundColor: '#6c757d',
              color: 'white',
              border: 'none',
              borderRadius: '4px',
              cursor: 'pointer'
            }}
          >
            New Session
          </button>
          <span style={{ fontSize: '14px', color: '#666' }}>
            Session: {sessionId.slice(-8)}
          </span>
        </div>
      </div>
      
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 350px', gap: '20px', marginBottom: '20px' }}>
        {/* Chat Interface */}
        <div style={{ backgroundColor: 'white', borderRadius: '8px', padding: '20px', boxShadow: '0 1px 3px rgba(0,0,0,0.1)' }}>
          <div style={{ 
            height: '400px', 
            overflowY: 'auto', 
            border: '1px solid #e9ecef', 
            borderRadius: '4px', 
            padding: '15px',
            marginBottom: '15px',
            backgroundColor: '#f8f9fa'
          }} id="chat-container">
            {messages.length === 0 ? (
              <div style={{ textAlign: 'center', color: '#6c757d', padding: '20px' }}>
                <p>Welcome to AICV Dashboard!</p>
                <p>Start a conversation to see real-time AI validation metrics.</p>
              </div>
            ) : (
              messages.map((message, index) => (
                <div
                  key={message.id || index}
                  style={{
                    marginBottom: '15px',
                    padding: '10px',
                    borderRadius: '8px',
                    backgroundColor: index % 2 === 0 ? '#e3f2fd' : '#f3e5f5',
                    borderLeft: `4px solid ${
                      message.score > 0.8 ? '#4caf50' : 
                      message.score > 0.6 ? '#ff9800' : '#f44336'
                    }`
                  }}
                >
                  <div style={{ fontWeight: 'bold', marginBottom: '4px', color: '#333' }}>
                    <span style={{ color: '#1976d2' }}>User</span> 
                    {message.timestamp && (
                      <span style={{ fontSize: '12px', color: '#666', marginLeft: '10px' }}>
                        {new Date(message.timestamp).toLocaleTimeString()}
                      </span>
                    )}
                  </div>
                  <div style={{ marginBottom: '6px', color: '#333' }}>{message.user}</div>
                  
                  <div style={{ fontWeight: 'bold', marginBottom: '4px', color: '#333' }}>
                    <span style={{ color: '#d81b60' }}>AI</span>
                  </div>
                  <div style={{ marginBottom: '8px', color: '#333' }}>{message.ai}</div>
                  
                  <div style={{ 
                    display: 'flex', 
                    justifyContent: 'space-between', 
                    alignItems: 'center',
                    fontSize: '12px',
                    color: '#666'
                  }}>
                    <span>Intent: <strong>{message.intent}</strong></span>
                    <div style={{ display: 'flex', gap: '10px' }}>
                      <span>Score: <strong style={{ 
                        color: message.score > 0.8 ? '#4caf50' : 
                        message.score > 0.6 ? '#ff9800' : '#f44336'
                      }}>
                        {message.score.toFixed(2)}
                      </strong></span>
                      <span>Sentiment: <strong style={{ 
                        color: message.sentiment > 0 ? '#4caf50' : 
                        message.sentiment < 0 ? '#f44336' : '#666'
                      }}>
                        {message.sentiment?.toFixed(2) || 'N/A'}
                      </strong></span>
                    </div>
                  </div>
                </div>
              ))
            )}
            <div ref={messagesEndRef} />
          </div>
          
          <div style={{ display: 'flex', gap: '10px' }}>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyPress={(e) => e.key === 'Enter' && sendMessage()}
              placeholder="Type your message... (e.g., 'hello', 'test validation', 'help')"
              disabled={!isAuthenticated || isLoading}
              style={{
                flex: 1,
                padding: '12px',
                border: '1px solid #ddd',
                borderRadius: '4px',
                fontSize: '14px'
              }}
            />
            <button
              onClick={sendMessage}
              disabled={!isAuthenticated || isLoading || !input.trim()}
              style={{
                padding: '12px 24px',
                backgroundColor: isLoading || !input.trim() ? '#6c757d' : '#007bff',
                color: 'white',
                border: 'none',
                borderRadius: '4px',
                cursor: isLoading || !input.trim() ? 'not-allowed' : 'pointer',
                fontSize: '14px',
                minWidth: '80px'
              }}
            >
              {isLoading ? 'Sending...' : 'Send'}
            </button>
          </div>
          
          <div style={{ marginTop: '10px', fontSize: '12px', color: '#666' }}>
            <strong>Tip:</strong> Try "hello" for greeting, "test validation" for testing, or any message to see AI validation scores
          </div>
        </div>
        
        {/* Metrics Sidebar */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Connection Status */}
          <div style={{ 
            backgroundColor: 'white', 
            padding: '15px', 
            borderRadius: '8px', 
            boxShadow: '0 1px 3px rgba(0,0,0,0.1)' 
          }}>
            <h3 style={{ margin: '0 0 10px 0', color: '#333' }}>Connection Status</h3>
            <div style={{ 
              display: 'flex', 
              alignItems: 'center', 
              gap: '8px',
              padding: '8px',
              backgroundColor: connectionStatus === 'connected' ? '#d4edda' : '#f8d7da',
              borderRadius: '4px',
              color: connectionStatus === 'connected' ? '#155724' : '#721c24'
            }}>
              <span style={{ fontSize: '20px' }}>
                {connectionStatus === 'connected' ? '🟢' : '🔴'}
              </span>
              <span style={{ fontWeight: '500' }}>
                {connectionStatus === 'connected' ? 'Connected to AI Server' : 'Disconnected'}
              </span>
            </div>
            {connectionStatus === 'disconnected' && (
              <div style={{ marginTop: '10px', padding: '8px', backgroundColor: '#fff3cd', borderRadius: '4px', fontSize: '12px' }}>
                Server may be down. Check backend at http://localhost:3000/health
              </div>
            )}
          </div>
          
          {/* Session Metrics */}
          {metrics && (
            <div style={{ 
              backgroundColor: 'white', 
              padding: '15px', 
              borderRadius: '8px', 
              boxShadow: '0 1px 3px rgba(0,0,0,0.1)' 
            }}>
              <h3 style={{ margin: '0 0 15px 0', color: '#333' }}>Session Metrics</h3>
              <div style={{ height: '250px' }}>
                <Bar data={barChartData} options={barOptions} />
              </div>
              <div style={{ marginTop: '10px', fontSize: '12px', textAlign: 'center', color: '#666' }}>
                <strong>Average Score:</strong> {metrics.avgScore?.toFixed(3) || 'N/A'}
                {metrics.avgScore && (
                  <span style={{ 
                    marginLeft: '5px',
                    color: metrics.avgScore > 0.8 ? '#4caf50' : 
                    metrics.avgScore > 0.6 ? '#ff9800' : '#f44336',
                    fontWeight: 'bold'
                  }}>
                    {metrics.avgScore > 0.8 ? 'Excellent' : 
                     metrics.avgScore > 0.6 ? 'Good' : 'Needs Improvement'}
                  </span>
                )}
              </div>
            </div>
          )}
          
          {/* Time Range Selector */}
          <div style={{ 
            backgroundColor: 'white', 
            padding: '15px', 
            borderRadius: '8px', 
            boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
            textAlign: 'center'
          }}>
            <h3 style={{ margin: '0 0 10px 0', color: '#333' }}>Chart Time Range</h3>
            <div style={{ display: 'flex', gap: '5px', justifyContent: 'center', flexWrap: 'wrap' }}>
              {(['1h', '6h', '24h'] as const).map(range => (
                <button
                  key={range}
                  onClick={() => setChartTimeRange(range)}
                  style={{
                    padding: '6px 12px',
                    backgroundColor: chartTimeRange === range ? '#007bff' : '#e9ecef',
                    color: chartTimeRange === range ? 'white' : '#333',
                    border: '1px solid #dee2e6',
                    borderRadius: '4px',
                    cursor: 'pointer',
                    fontSize: '12px'
                  }}
                >
                  {range}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
      
      {/* Response Quality Chart */}
      <div style={{ 
        backgroundColor: 'white', 
        padding: '20px', 
        borderRadius: '8px', 
        boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
        marginBottom: '20px'
      }}>
        <h2 style={{ margin: '0 0 15px 0', color: '#333' }}>Real-time Response Quality Metrics</h2>
        <div style={{ height: '400px' }}>
          {messages.length > 0 ? (
            <Line data={lineChartData} options={lineOptions} />
          ) : (
            <div style={{ 
              textAlign: 'center', 
              padding: '40px', 
              color: '#6c757d' 
            }}>
              <p>No conversation data yet</p>
              <p>Start chatting to see AI validation metrics in real-time</p>
            </div>
          )}
        </div>
        <div style={{ marginTop: '10px', fontSize: '14px', color: '#666' }}>
          <strong>Validation Metrics:</strong> 
          Validity Score (>0.7 = Good), Sentiment (-1 to +1), Real-time updates via WebSocket
        </div>
      </div>
      
      {/* Testing Controls */}
      <div style={{ 
        backgroundColor: '#fff3cd', 
        padding: '15px', 
        borderRadius: '8px', 
        border: '1px solid #ffeaa7' 
      }}>
        <h3 style={{ margin: '0 0 10px 0', color: '#856404' }}>🧪 Testing Controls</h3>
        <div style={{ display: 'flex', gap: '15px', flexWrap: 'wrap' }}>
          <button
            onClick={() => setInput('hello')}
            style={{
              padding: '8px 16px',
              backgroundColor: '#28a745',
              color: 'white',
              border: 'none',
              borderRadius: '4px',
              cursor: 'pointer'
            }}
          >
            Test Greeting
          </button>
          <button
            onClick={() => setInput('test validation')}
            style={{
              padding: '8px 16px',
              backgroundColor: '#007bff',
              color: 'white',
              border: 'none',
              borderRadius: '4px',
              cursor: 'pointer'
            }}
          >
            Test Validation
          </button>
          <button
            onClick={() => setInput('help me with AI testing')}
            style={{
              padding: '8px 16px',
              backgroundColor: '#ffc107',
              color: '#212529',
              border: 'none',
              borderRadius: '4px',
              cursor: 'pointer'
            }}
          >
            Test Help Request
          </button>
          <button
            onClick={async () => {
              try {
                const response = await axios.post('/api/test/validate-config', {}, {
                  headers: { 'Authorization': `Bearer ${token}` }
                });
                alert(`Config Test: ${response.data.status}\nScore: ${response.data.score}`);
              } catch (error: any) {
                alert(`Config Test Failed: ${error.response?.data?.error || error.message}`);
              }
            }}
            style={{
              padding: '8px 16px',
              backgroundColor: '#6f42c1',
              color: 'white',
              border: 'none',
              borderRadius: '4px',
              cursor: 'pointer'
            }}
          >
            Validate Config
          </button>
        </div>
        <div style={{ marginTop: '10px', fontSize: '12px', color: '#856404' }}>
          <strong>Expected Results:</strong> 
          Greeting → Score 0.85+, Validation → Score 0.75+, Help → Score 0.80+
        </div>
      </div>
      
      {/* Logout */}
      <div style={{ textAlign: 'center', marginTop: '20px', paddingTop: '20px', borderTop: '1px solid #dee2e6' }}>
        <button
          onClick={() => {
            localStorage.removeItem('token');
            localStorage.removeItem('user');
            setIsAuthenticated(false);
            setToken('');
            setMessages([]);
            if (socket) socket.disconnect();
          }}
          style={{
            padding: '8px 16px',
            backgroundColor: '#dc3545',
            color: 'white',
            border: 'none',
            borderRadius: '4px',
            cursor: 'pointer'
          }}
        >
          Logout
        </button>
      </div>
    </div>
  );
};

export default App;
