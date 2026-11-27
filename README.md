# Verity — Backend API

Express & MongoDB API server for the Verity Academic Query Assistant.

## Tech Stack
- **Runtime**: Node.js
- **Framework**: Express.js
- **Database**: MongoDB (via Mongoose)
- **Authentication**: JWT & bcryptjs

## Getting Started

### Prerequisites
- Node.js >= 20
- MongoDB running locally or accessible via URI

### Installation
```bash
npm install
```

### Environment Configuration
Copy the example environment file and update secrets if needed:
```bash
cp .env.example .env
```

### Running the Server
```bash
# Development (with nodemon)
npm run dev

# Production
npm start
```
