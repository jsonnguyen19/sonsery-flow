# E2E Test API Documentation

## Overview

This document describes the API endpoints for the E2E test suite.

## Base URL

```
http://localhost:3000/api
```

## Endpoints

### Users

#### GET /users

Get all users.

**Response:**
```json
{
  "data": [
    { "id": 1, "name": "John Doe", "email": "john@example.com" }
  ],
  "total": 1,
  "page": 1,
  "limit": 10
}
```

#### POST /users

Create a new user.

**Body:**
```json
{
  "name": "Jane Doe",
  "email": "jane@example.com"
}
```

### Posts

#### GET /posts/:id

Get a specific post.

**Parameters:**
- `id` (path) - Post ID

**Response:**
```json
{
  "id": 1,
  "title": "Hello World",
  "content": "...",
  "authorId": 1,
  "createdAt": "2024-01-01T00:00:00.000Z"
}
```

### Health

#### GET /health

Health check endpoint.

**Response:**
```json
{
  "status": "ok",
  "timestamp": "2024-01-01T00:00:00.000Z",
  "uptime": 3600
}
```

## Error Handling

All endpoints return standard error responses:

```json
{
  "error": "Error message",
  "code": "ERROR_CODE",
  "status": 400
}
```
