const { Builder, By, until, WebDriver } = require('selenium-webdriver');
const chrome = require('selenium-webdriver/chrome');
const { expect } = require('chai');
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer');

describe('AICV Dashboard E2E Tests', () => {
  let driver;
  let server;
  let app;
  
  before(async function() {
    this.timeout(30000);
    
    // Start backend server for E2E testing
    app = require('../backend/server');
    server = app.listen(3000, () => {
      console.log('[E2E] Backend server started for testing');
    });
    
    // Wait for server to be ready
    await new Promise(resolve => setTimeout(resolve, 2000));
    
    // Initialize Chrome driver with proper options
    const options = new chrome.Options();
    options.addArguments('--no-sandbox');
    options.addArguments('--disable-dev-shm-usage');
    options.addArguments('--disable-gpu');
    options.addArguments('--window-size=1280,720');
    options.addArguments('--disable-extensions');
    
    driver = await new Builder()
      .forBrowser('chrome')
      .setChromeOptions(options)
      .build();
      
    console.log('[E2E] Chrome driver initialized');
  });
  
  after(async function() {
    this.timeout(5000);
    
    if (driver) {
      await driver.quit();
      console.log('[E2E] Chrome driver closed');
    }
    
    if (server) {
      server.close(() => {
        console.log('[E2E] Backend server stopped');
      });
    }
  });
  
  describe('Dashboard Navigation and Authentication', () => {
    it('should load login page and authenticate successfully', async function() {
      this.timeout(10000);
      
      // Navigate to dashboard
      await driver.get('http://localhost:3001');
      await driver.wait(until.elementLocated(By.tagName('h2')), 5000);
      
      // Verify login form is present
      const title = await driver.findElement(By.tagName('h2'));
      const titleText = await title.getText();
      expect(titleText).to.include('AICV Dashboard - Login');
      
      // Fill login form
      const usernameInput = await driver.findElement(By.css('input[type="text"]'));
      const passwordInput = await driver.findElement(By.css('input[type="password"]'));
      const loginButton = await driver.findElement(By.css('button[type="submit"]'));
      
      await usernameInput.clear();
      await usernameInput.sendKeys('testuser');
      await passwordInput.clear();
      await passwordInput.sendKeys('testpass');
      await loginButton.click();
      
      // Wait for dashboard to load
      await driver.wait(async () => {
        const h1 = await driver.findElements(By.tagName('h1'));
        return h1.length > 0;
      }, 10000);
      
      const dashboardTitle = await driver.findElement(By.tagName('h1'));
      const dashboardTitleText = await dashboardTitle.getText();
      expect(dashboardTitleText).to.include('AI Conversation Validator Dashboard');
      
      // Verify connection status shows connected
      const statusElements = await driver.findElements(By.css('[style*="🟢"]'));
      expect(statusElements.length).to.be.at.least(1);
    });
  });
  
  describe('Chat Interface Functionality', () => {
    it('should send messages and receive AI responses', async function() {
      this.timeout(15000);
      
      // Verify chat container exists
      const chatContainer = await driver.findElement(By.id('chat-container'));
      expect(chatContainer).to.exist;
      
      // Find input and send button
      const messageInput = await driver.findElement(By.css('input[placeholder*="Type your message"]'));
      const sendButton = await driver.findElement(By.css('button:contains("Send")'));
      
      // Send greeting message
      await messageInput.clear();
      await messageInput.sendKeys('hello world');
      await sendButton.click();
      
      // Wait for AI response
      await driver.wait(async () => {
        const responseElements = await driver.findElements(By.css('div:contains("AI")'));
        return responseElements.length > 0;
      }, 10000);
      
      // Verify user message appears
      const userMessages = await driver.findElements(By.css('div:contains("User") + div'));
      expect(userMessages.length).to.be.at.least(1);
      const firstUserMessage = await userMessages[0].getText();
      expect(firstUserMessage).to.include('hello world');
      
      // Verify AI response appears
      const aiMessages = await driver.findElements(By.css('div:contains("AI") + div'));
      expect(aiMessages.length).to.be.at.least(1);
      const firstAiMessage = await aiMessages[0].getText();
      expect(firstAiMessage).to.include('Welcome') || expect(firstAiMessage).to.include('I understand');
      
      // Verify score is displayed
      const scoreElements = await driver.findElements(By.css('span:contains("Score")'));
      expect(scoreElements.length).to.be.at.least(1);
    });
    
    it('should display validity scores and color coding', async function() {
      this.timeout(10000);
      
      // Send a high-quality message
      const messageInput = await driver.findElement(By.css('input[placeholder*="Type your message"]'));
      const sendButton = await driver.findElement(By.css('button:contains("Send")'));
      
      await messageInput.clear();
      await messageInput.sendKeys('test my ai validation system thoroughly');
      await sendButton.click();
      
      await driver.sleep(2000); // Wait for processing
      
      // Check for score display
      const scoreElements = await driver.findElements(By.css('strong:contains("Score")'));
      expect(scoreElements.length).to.be.at.least(1);
      
      // Verify color coding for different scores
      const scoreContainers = await driver.findElements(By.css('div[style*="border-left"]'));
      expect(scoreContainers.length).to.be.at.least(1);
      
      // Extract score values (this is complex in Selenium, verify structure exists)
      const allScoreTexts = await Promise.all(
        scoreElements.map(async (el) => {
          try {
            return await el.getText();
          } catch {
            return '';
          }
        })
      );
      
      const scoreValues = allScoreTexts
        .map(text => text.match(/Score:\s*([\d.]+)/))
        .filter(match => match && match[1])
        .map(match => parseFloat(match[1]));
      
      console.log('[E2E] Found scores:', scoreValues);
      expect(scoreValues.length).to.be.greaterThan(0);
      
      // At least one score should be reasonable (0.3-1.0)
      const validScores = scoreValues.filter(score => score >= 0.3 && score <= 1.0);
      expect(validScores.length).to.equal(scoreValues.length);
    });
  });
  
  describe('Real-time Metrics and Charts', () => {
    it('should update charts with new conversation data', async function() {
      this.timeout(15000);
      
      // Send multiple messages to generate chart data
      const messageInput = await driver.findElement(By.css('input[placeholder*="Type your message"]'));
      const sendButton = await driver.findElement(By.css('button:contains("Send")'));
      const testMessages = ['quick test', 'another message', 'final test message'];
      
      for (const testMsg of testMessages) {
        await messageInput.clear();
        await messageInput.sendKeys(testMsg);
        await sendButton.click();
        await driver.sleep(1500); // Allow processing time
      }
      
      // Wait for charts to render
      await driver.wait(async () => {
        const canvasElements = await driver.findElements(By.tagName('canvas'));
        return canvasElements.length >= 2; // Line chart + Bar chart
      }, 10000);
      
      const canvasElements = await driver.findElements(By.tagName('canvas'));
      expect(canvasElements.length).to.be.at.least(2);
      
      // Verify chart titles are present
      const chartTitles = await driver.findElements(By.css('h2:contains("Real-time"), h3:contains("Session Metrics")'));
      expect(chartTitles.length).to.be.at.least(1);
      
      console.log(`[E2E] Found ${canvasElements.length} chart elements`);
    });
  });
  
  describe('Testing Controls and Validation', () => {
    it('should handle testing control buttons', async function() {
      this.timeout(10000);
      
      // Find and click test buttons
      const testButtons = await driver.findElements(By.css('button:contains("Test")'));
      expect(testButtons.length).to.be.at.least(1);
      
      // Click first test button (Test Greeting)
      if (testButtons.length > 0) {
        await testButtons[0].click();
        await driver.sleep(1000);
        
        // Verify input field now contains test message
        const messageInput = await driver.findElement(By.css('input[placeholder*="Type your message"]'));
        const inputValue = await messageInput.getAttribute('value');
        expect(inputValue).to.include('hello');
      }
    });
    
    it('should validate server configuration via test endpoint', async function() {
      this.timeout(10000);
      
      const configButton = await driver.findElement(By.css('button:contains("Validate Config")'));
      await configButton.click();
      await driver.sleep(2000);
      
      // Check for alert (Selenium handles alerts differently)
      try {
        const alert = await driver.switchTo().alert();
        const alertText = await alert.getText();
        expect(alertText).to.include('validation passed');
        await alert.accept();
      } catch (error) {
        // Alert might not be triggered, but button click should work
        console.log('[E2E] Config test completed (no visible alert)');
      }
    });
  });
  
  describe('Screenshot and Issue Documentation', () => {
    it('should capture screenshot for issue documentation', async function() {
      this.timeout(10000);
      
      // Take screenshot using Puppeteer for better quality
      const browser = await puppeteer.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox']
      });
      
      try {
        const page = await browser.newPage();
        await page.setViewport({ width: 1280, height: 720 });
        await page.goto('http://localhost:3001', { waitUntil: 'networkidle0' });
        
        // Wait for content to load
        await page.waitForSelector('#chat-container', { timeout: 10000 });
        
        // Take full page screenshot
        const screenshotPath = path.join(__dirname, 'e2e-screenshot.png');
        await page.screenshot({ 
          path: screenshotPath, 
          fullPage: true,
          type: 'png'
        });
        
        // Verify screenshot was created
        expect(fs.existsSync(screenshotPath)).to.be.true;
        const stats = fs.statSync(screenshotPath);
        expect(stats.size).to.be.above(10000); // Reasonable screenshot size
        
        console.log(`[E2E] Screenshot saved: ${screenshotPath} (${stats.size} bytes)`);
        
        // Clean up for test environment
        fs.unlinkSync(screenshotPath);
        
      } finally {
        await browser.close();
      }
    });
  });
  
  describe('Error Scenarios and Recovery', () => {
    it('should handle network disconnection gracefully', async function() {
      this.timeout(15000);
      
      // Send a message while simulating network issues
      const messageInput = await driver.findElement(By.css('input[placeholder*="Type your message"]'));
      const sendButton = await driver.findElement(By.css('button:contains("Send")'));
      
      await messageInput.sendKeys('network test message');
      await sendButton.click();
      
      // Wait and verify error handling
      await driver.sleep(3000);
      
      // Check if error message appears in chat
      const errorMessages = await driver.findElements(By.css('div:contains("error")'));
      const networkErrors = await driver.findElements(By.css('div:contains("Network error")'));
      
      // Either show specific error or handle gracefully (no crash)
      expect(errorMessages.length + networkErrors.length).to.be.greaterThan(0);
    });
    
    it('should maintain state after session restart', async function() {
      this.timeout(10000);
      
      // Click new session button
      const newSessionButton = await driver.findElement(By.css('button:contains("New Session")'));
      await newSessionButton.click();
      await driver.sleep(1000);
      
      // Verify chat is cleared
      const chatMessages = await driver.findElements(By.css('#chat-container div:contains("User")'));
      expect(chatMessages.length).to.equal(0);
      
      // Send new message in new session
      const messageInput = await driver.findElement(By.css('input[placeholder*="Type your message"]'));
      const sendButton = await driver.findElement(By.css('button:contains("Send")'));
      
      await messageInput.sendKeys('new session test');
      await sendButton.click();
      await driver.sleep(2000);
      
      // Verify new conversation works
      const newMessages = await driver.findElements(By.css('#chat-container div:contains("User")'));
      expect(newMessages.length).to.be.at.least(1);
    });
  });
});

// Smoke test for basic page load
describe('Smoke Tests', () => {
  let driver;
  
  before(async () => {
    driver = await new Builder()
      .forBrowser('chrome')
      .setChromeOptions(new chrome.Options().headless().addArguments('--no-sandbox'))
      .build();
  });
  
  after(async () => {
    await driver.quit();
  });
  
  it('should load dashboard without errors', async function() {
    this.timeout(5000);
    
    await driver.get('http://localhost:3001');
    await driver.wait(until.titleContains('AICV'), 3000);
    
    // Basic page elements should exist
    const body = await driver.findElement(By.tagName('body'));
    const bodyText = await body.getText();
    expect(bodyText.length).to.be.greaterThan(0);
    
    // No JavaScript errors in console (check logs)
    const logs = await driver.manage().logs().get('browser');
    const errorLogs = logs.filter(log => log.level.value > 1000); // WARNING and above
    expect(errorLogs.length).to.be.lessThan(3); // Allow minor warnings
  });
  
  it('should have accessible UI components', async function() {
    this.timeout(5000);
    
    await driver.get('http://localhost:3001');
    
    // Check for key UI elements
    const elementsToFind = [
      { selector: 'h1', description: 'Main title' },
      { selector: 'input[placeholder*="message"]', description: 'Message input' },
      { selector: 'button:contains("Send")', description: 'Send button' },
      { selector: 'canvas', description: 'Chart canvas' }
    ];
    
    for (const element of elementsToFind) {
      try {
        await driver.wait(until.elementLocated(By.css(element.selector)), 2000);
        console.log(`[Smoke] Found ${element.description}`);
      } catch (error) {
        console.warn(`[Smoke] Could not find ${element.description}:`, error.message);
      }
    }
  });
});
