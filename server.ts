import express, { Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const PORT = 3000;
const HOST = '0.0.0.0';

// Server-only administrative password configuration
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Mehedi@#23877';

// In-memory active session tokens (token -> expiration timestamp)
const activeSessions = new Map<string, number>();

// Rate-limiting tracking (IP -> { count: number, resetTime: number })
const failedAttempts = new Map<string, { count: number; resetTime: number }>();

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string') {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function verifyAdminPassword(inputPassword: string): boolean {
  if (typeof inputPassword !== 'string' || !inputPassword) {
    return false;
  }
  // Constant-time SHA-256 hash comparison prevents timing attacks and side-channels
  const expectedHash = crypto.createHash('sha256').update(ADMIN_PASSWORD).digest();
  const inputHash = crypto.createHash('sha256').update(inputPassword).digest();
  return crypto.timingSafeEqual(expectedHash, inputHash);
}

// Clean up expired sessions and rate limit records periodically
setInterval(() => {
  const now = Date.now();
  for (const [token, exp] of activeSessions.entries()) {
    if (exp <= now) {
      activeSessions.delete(token);
    }
  }
  for (const [ip, data] of failedAttempts.entries()) {
    if (data.resetTime <= now) {
      failedAttempts.delete(ip);
    }
  }
}, 60000);

async function startServer() {
  const app = express();

  // Middleware
  app.use(express.json());

  // Health check
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok' });
  });

  // Admin authentication verification endpoint
  app.post('/api/admin/verify', (req: Request, res: Response): void => {
    const ip = getClientIp(req);
    const now = Date.now();

    // Check rate limit (max 10 attempts per 5 minutes per IP)
    const rateData = failedAttempts.get(ip);
    if (rateData && rateData.resetTime > now && rateData.count >= 10) {
      const waitSeconds = Math.ceil((rateData.resetTime - now) / 1000);
      res.status(429).json({
        success: false,
        message: `Too many failed attempts. Please try again in ${waitSeconds} seconds.`,
      });
      return;
    }

    const { password } = req.body;

    if (!password || typeof password !== 'string') {
      res.status(400).json({ success: false, message: 'Password is required' });
      return;
    }

    const isValid = verifyAdminPassword(password);

    if (isValid) {
      // Clear failed attempts on success
      failedAttempts.delete(ip);

      // Generate secure cryptographic session token valid for 4 hours
      const token = crypto.randomBytes(32).toString('hex');
      const expiresAt = now + 4 * 60 * 60 * 1000;
      activeSessions.set(token, expiresAt);

      res.json({
        success: true,
        token,
        message: 'Admin authentication verified',
      });
    } else {
      // Record failed attempt
      const existing = failedAttempts.get(ip);
      if (existing && existing.resetTime > now) {
        existing.count += 1;
      } else {
        failedAttempts.set(ip, { count: 1, resetTime: now + 5 * 60 * 1000 });
      }

      res.status(401).json({
        success: false,
        message: 'Incorrect administrator password.',
      });
    }
  });

  // Check if session token is still valid
  app.post('/api/admin/check-session', (req: Request, res: Response) => {
    const authHeader = req.headers.authorization;
    const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : null;
    const token = bearerToken || req.body?.token;

    if (!token || typeof token !== 'string') {
      res.json({ valid: false });
      return;
    }

    const exp = activeSessions.get(token);
    if (exp && exp > Date.now()) {
      res.json({ valid: true });
    } else {
      if (exp) activeSessions.delete(token);
      res.json({ valid: false });
    }
  });

  // Logout / invalidate session
  app.post('/api/admin/logout', (req: Request, res: Response) => {
    const authHeader = req.headers.authorization;
    const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : null;
    const token = bearerToken || req.body?.token;

    if (token && typeof token === 'string') {
      activeSessions.delete(token);
    }

    res.json({ success: true });
  });

  // Public (non-secured) Google Drive file proxy so public HTML documents uploaded to Drive can render directly
  app.get('/api/drive/public-file/:fileId', async (req: Request, res: Response) => {
    const fileId = (req.params.fileId || '').trim();
    if (!/^[a-zA-Z0-9_-]{10,120}$/.test(fileId)) {
      res.status(400).json({ error: 'Invalid Drive file ID' });
      return;
    }

    try {
      const driveUrl = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`;
      const upstream = await fetch(driveUrl, { redirect: 'follow' });
      if (!upstream.ok) {
        res.status(upstream.status).send('File is unavailable or protected.');
        return;
      }

      const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
      // Ensure protected/login pages returned by Google aren't served as document content
      const finalUrl = upstream.url || '';
      if (finalUrl.includes('accounts.google.com')) {
        res.status(403).send('This file requires authorized Google Drive viewer access.');
        return;
      }

      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=300');
      const arrayBuf = await upstream.arrayBuffer();
      res.send(Buffer.from(arrayBuf));
    } catch (err) {
      console.error('Public Drive proxy error:', err);
      res.status(502).send('Could not load file from Google Drive.');
    }
  });



  // Vite development middleware or static production serving
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });

    app.use(async (req, res, next) => {
      const rawUrl = req.url || '/';
      const qIdx = rawUrl.indexOf('?');
      const parsedPath = qIdx === -1 ? rawUrl : rawUrl.slice(0, qIdx);
      const query = qIdx === -1 ? '' : rawUrl.slice(qIdx);
      const lower = parsedPath.toLowerCase();

      // Deep linked archives path: /archives.html/... or /archives/...
      if (
        lower.startsWith('/archives.html/') ||
        lower.startsWith('/archives/')
      ) {
        try {
          const htmlPath = path.resolve(process.cwd(), 'archives.html');
          let template = await fs.promises.readFile(htmlPath, 'utf-8');
          template = await vite.transformIndexHtml(req.url, template);
          res.status(200).set({ 'Content-Type': 'text/html' }).end(template);
          return;
        } catch (e) {
          next(e);
          return;
        }
      }

      // Grammar module rewrite: /grammar, /grammar/, /Grammar, /Grammar/
      if (lower === '/grammar' || lower === '/grammar/' || lower === '/grammar/index' || lower === '/grammar/index.html') {
        req.url = '/grammar/index.html' + query;
        next();
        return;
      }

      // Extensionless to .html rewrite for development (skip Vite internals /@*, /src/*, /node_modules/*, /api/*)
      if (
        req.method === 'GET' &&
        !parsedPath.includes('.') &&
        parsedPath !== '/' &&
        !lower.startsWith('/api') &&
        !parsedPath.startsWith('/@') &&
        !parsedPath.startsWith('/src/') &&
        !parsedPath.startsWith('/node_modules/') &&
        !lower.startsWith('/grammar')
      ) {
        const candidate = path.resolve(process.cwd(), parsedPath.replace(/^\/+/, '') + '.html');
        if (fs.existsSync(candidate)) {
          req.url = parsedPath + '.html' + query;
        }
      }
      next();
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath, { extensions: ["html"] }));
    app.get(['/grammar', '/grammar/', '/Grammar', '/Grammar/'], (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'grammar', 'index.html'));
    });
    app.get(['/archives.html/*', '/Archives.html/*', '/archives/*', '/Archives/*'], (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'archives.html'));
    });
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`Class Caddy Server running on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
