require('dotenv').config();
const express = require('express');
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');
const { EventEmitter } = require('events');

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const events = new EventEmitter();
const PORT = Number(process.env.PORT || 5000);
const SECRET = process.env.JWT_SECRET;
if (!SECRET || SECRET.length < 20) {
  console.error('Set JWT_SECRET (at least 20 characters) in .env before starting.');
  process.exit(1);
}
const dbPath = path.join(__dirname, 'data.json');
function readDB() {
  if (!fs.existsSync(dbPath)) return { users: [], notes: [] };
  return JSON.parse(fs.readFileSync(dbPath, 'utf8'));
}
function saveDB(db) {
  const temp = dbPath + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(db, null, 2));
  fs.renameSync(temp, dbPath);
}
const uid = () => crypto.randomUUID();
app.use(express.json({ limit: '20kb' }));
app.use(express.static(path.join(__dirname, 'public')));
const publicUser = user => ({ id: user.id, username: user.username, email: user.email, role: user.role });
function auth(req, res, next) {
  const token = /^Bearer (.+)$/i.exec(req.headers.authorization || '')?.[1];
  if (!token) return res.status(401).json({ message: 'No token provided' });
  try {
    const payload = jwt.verify(token, SECRET, { algorithms: ['HS256'] });
    const user = readDB().users.find(u => u.id === payload.id);
    if (!user) return res.status(401).json({ message: 'User no longer exists' });
    req.user = user;
    next();
  } catch {
    return res.status(401).json({ message: 'Invalid or expired token' });
  }
}
const adminOnly = (req, res, next) => req.user.role === 'admin' ? next() : res.status(403).json({ message: 'Admin access required' });

events.on('user:registered', user => console.log('[event] User registered:', user.username));
events.on('user:login', user => console.log('[event] User logged in:', user.username));
events.on('note:created', note => console.log('[event] Note created:', note.id));

app.post('/api/auth/signup', async (req, res) => {
  const { username, email, password } = req.body || {};
  if (typeof username !== 'string' || username.trim().length < 2 || typeof email !== 'string' || !/^\S+@\S+\.\S+$/.test(email) || typeof password !== 'string' || password.length < 6)
    return res.status(400).json({ message: 'Valid username, email and password (minimum 6 characters) required' });
  const db = readDB();
  const normalizedEmail = email.trim().toLowerCase();
  if (db.users.some(u => u.email === normalizedEmail)) return res.status(409).json({ message: 'Email already registered' });
  const user = { id: uid(), username: username.trim(), email: normalizedEmail, passwordHash: await bcrypt.hash(password, 10), role: normalizedEmail === (process.env.ADMIN_EMAIL || '').trim().toLowerCase() ? 'admin' : 'user' };
  db.users.push(user);
  saveDB(db);
  events.emit('user:registered', user);
  return res.status(201).json({ message: 'User registered', user: publicUser(user) });
});
app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body || {};
  if (typeof email !== 'string' || typeof password !== 'string') return res.status(400).json({ message: 'Email and password required' });
  const user = readDB().users.find(u => u.email === email.trim().toLowerCase());
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) return res.status(401).json({ message: 'Invalid credentials' });
  const token = jwt.sign({ id: user.id }, SECRET, { expiresIn: '2h', algorithm: 'HS256' });
  events.emit('user:login', user);
  res.json({ message: 'Login successful', token, user: publicUser(user) });
});
app.get('/api/profile', auth, (req, res) => res.json({ user: publicUser(req.user) }));
app.get('/api/admin/users', auth, adminOnly, (req, res) => res.json(readDB().users.map(publicUser)));
app.get('/api/notes', auth, (req, res) => res.json(readDB().notes.filter(n => n.owner === req.user.id)));
app.post('/api/notes', auth, (req, res) => {
  const { title, content } = req.body || {};
  if (typeof title !== 'string' || !title.trim() || typeof content !== 'string') return res.status(400).json({ message: 'Title and content required' });
  const db = readDB();
  const note = { id: uid(), title: title.trim(), content, owner: req.user.id, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
  db.notes.push(note);
  saveDB(db);
  events.emit('note:created', note);
  res.status(201).json(note);
});
app.put('/api/notes/:id', auth, (req, res) => {
  const db = readDB();
  const note = db.notes.find(n => n.id === req.params.id && n.owner === req.user.id);
  if (!note) return res.status(404).json({ message: 'Note not found' });
  const { title, content } = req.body || {};
  if ((title === undefined && content === undefined) || (title !== undefined && (typeof title !== 'string' || !title.trim())) || (content !== undefined && typeof content !== 'string')) return res.status(400).json({ message: 'Invalid note fields' });
  if (title !== undefined) note.title = title.trim();
  if (content !== undefined) note.content = content;
  note.updatedAt = new Date().toISOString();
  saveDB(db);
  res.json(note);
});
app.delete('/api/notes/:id', auth, (req, res) => {
  const db = readDB();
  const index = db.notes.findIndex(n => n.id === req.params.id && n.owner === req.user.id);
  if (index < 0) return res.status(404).json({ message: 'Note not found' });
  db.notes.splice(index, 1);
  saveDB(db);
  res.json({ message: 'Note deleted' });
});
io.use((socket, next) => {
  try {
    const token = socket.handshake.auth.token;
    const payload = jwt.verify(token, SECRET, { algorithms: ['HS256'] });
    const user = readDB().users.find(u => u.id === payload.id);
    if (!user) return next(new Error('Unauthorized'));
    socket.data.user = publicUser(user);
    next();
  } catch { next(new Error('Unauthorized')); }
});
io.on('connection', socket => {
  const user = socket.data.user;
  console.log('[chat] User connected:', user.username);
  socket.join('general');
  socket.on('chat:message', data => {
    if (!data || typeof data.text !== 'string' || !data.text.trim() || data.text.length > 500) return;
    const message = { id: uid(), username: user.username, text: data.text.trim(), room: 'general', time: new Date().toISOString() };
    io.to('general').emit('chat:message', message);
    console.log(`[general] ${message.username}: ${message.text}`);
  });
  socket.on('disconnect', () => console.log('[chat] User disconnected:', user.username));
});
app.use((err, req, res, next) => {
  if (err instanceof SyntaxError && err.status === 400) return res.status(400).json({ message: 'Invalid JSON' });
  console.error(err);
  res.status(500).json({ message: 'Internal server error' });
});
server.listen(PORT, () => console.log(`[server] listening on http://localhost:${PORT}`));
