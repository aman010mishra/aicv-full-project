const { Sequelize, DataTypes } = require('sequelize');

// Database configuration with proper credentials
const sequelize = new Sequelize('aicv_test', 'aicv_user', 'a1cvpass', {
  host: 'localhost',
  port: 5432,
  dialect: 'postgres',
  logging: console.log, // Enable for debugging in VS Code Output panel
  pool: {
    max: 5,
    min: 0,
    acquire: 30000,
    idle: 10000
  }
});

const Conversation = sequelize.define('Conversation', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  userMessage: {
    type: DataTypes.TEXT,
    allowNull: false,
    validate: {
      len: [1, 1000],
      notEmpty: true
    }
  },
  aiResponse: {
    type: DataTypes.TEXT,
    allowNull: false,
    validate: {
      len: [1, 500]
    }
  },
  validityScore: {
    type: DataTypes.FLOAT,
    allowNull: false,
    validate: {
      min: 0,
      max: 1,
      isFloat: true
    },
    defaultValue: 0.5
  },
  sessionId: {
    type: DataTypes.STRING(255),
    allowNull: false,
    validate: {
      notEmpty: true,
      len: [1, 255]
    }
  }
}, {
  tableName: 'Conversations',
  timestamps: true,
  underscored: false,
  indexes: [
    { fields: ['sessionId'] },
    { fields: ['validityScore'] },
    { fields: ['createdAt'] }
  ]
});

// Class methods for testing and validation
Conversation.validateBatch = async function(messages) {
  const results = [];
  for (const msg of messages) {
    const score = await this.calculateValidityScore(msg);
    results.push({ message: msg, score, valid: score > 0.7 });
  }
  return results;
};

Conversation.calculateValidityScore = function(message) {
  const natural = require('natural');
  const tokenizer = new natural.WordTokenizer();
  const intent = tokenizer.tokenize(message).join(' ');
  const wordCount = intent.split(' ').length;
  const intentScore = Math.min(wordCount * 0.1, 1.0);
  return Math.max(0.5, intentScore); // Basic NLP scoring
};

// Association and hooks
Conversation.addHook('beforeCreate', async (conversation) => {
  if (!conversation.validityScore) {
    conversation.validityScore = await Conversation.calculateValidityScore(conversation.userMessage);
  }
});

module.exports = { Conversation, sequelize };
