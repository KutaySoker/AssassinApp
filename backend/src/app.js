// backend/src/app.js
const express = require('express');
const cors = require('cors');
const routes = require('./routes/index');

const app = express();

// CORS - frontend (vite) ve electron icin acik
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Assassin-ID']
}));

app.use(express.json({ limit: '10mb' }));

// Health check - frontend "backend ayakta mi?" diye bunu sorabilir
app.get('/api/health', (req, res) => res.json({ ok: true, ts: Date.now() }));

// KRITIK: frontend tum istekleri /api/scan/... uzerinden yapiyor
app.use('/api/scan', routes);

module.exports = app;
