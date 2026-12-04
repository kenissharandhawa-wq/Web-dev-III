# Lab 4 — Secure Connect and Communication Platform

Web Dev III, Unit 4. A Node.js + Express backend with bcrypt, JWT, protected notes CRUD, admin-only access, EventEmitter logging and Socket.IO real-time chat. A simple browser interface is included for demonstration.

## Run

1. Install Node.js (LTS).
2. Open this folder in VS Code terminal.
3. Run `npm install`.
4. Copy `.env.example` to `.env` and replace `JWT_SECRET` with your own long random secret (at least 20 characters). Optionally change `ADMIN_EMAIL` **before** registering an admin user.
5. Run `npm start`.
6. Open http://localhost:5000 in your browser.

User records and notes are stored in a local `data.json` file automatically created on first write. This is a lightweight file-based database for classroom demonstration; no MongoDB setup is required. Do not commit `.env` or `data.json`.

## Postman test sequence

Set Body -> raw -> JSON and Content-Type: application/json.

1. **POST** `http://localhost:5000/api/auth/signup` with `{ "username":"Victor", "email":"victor@example.com", "password":"123456" }` — expect 201.
2. **POST** `http://localhost:5000/api/auth/login` with `{ "email":"victor@example.com", "password":"123456" }` — expect 200 and a JWT token.
3. **GET** `http://localhost:5000/api/notes` without Authorization — expect 401.
4. In Postman Authorization -> Bearer Token, paste the login token.
5. **POST** `/api/notes` with `{ "title":"My First Note", "content":"This is my first note of Web Dev III." }` — expect 201.
6. **GET** `/api/notes` with token — expect 200 and your note.
7. **PUT** `/api/notes/NOTE_ID` with `{ "title":"Updated Note", "content":"Updated content" }` — expect 200.
8. **DELETE** `/api/notes/NOTE_ID` — expect 200.
9. **GET** `/api/profile` with token — expect 200.
10. **GET** `/api/admin/users` with normal user token — expect 403. Register and log in with the `ADMIN_EMAIL` address to test 200.

For chat: log in through the browser in two separate tabs, enter messages, and observe live delivery and the server console. Browser tab sessions are separate using sessionStorage.

## Security / scope

Passwords are bcrypt-hashed; JWTs expire in two hours; protected routes check the token and current user; notes are owner-scoped; Socket.IO connections require JWT authentication; chat text is rendered as text, not HTML. This is a classroom demo, not a production-ready system (no rate limiting, durable chat history, or concurrent-write database guarantees). Never use the sample password for real accounts.
