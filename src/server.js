import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { connectDB, disconnectDB } from './config/db.js';
import { getAllowedOrigins, validateAuthConfiguration } from './config/auth.js';
import authRoutes from './routes/authRoutes.js';
import experienceRoutes from './routes/experienceRoutes.js';
import paymentRoutes from './routes/paymentRoutes.js';
import { handlePaystackWebhook } from './controllers/paystackController.js';
import { getPaystackCheckoutConfig } from './services/paystackService.js';
import openApiSpec from './docs/openapi.js';

validateAuthConfiguration();

const app = express();
const allowedOrigins = getAllowedOrigins();
const port = Number(process.env.PORT) || 5000;
const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS) || 0;

if (trustProxyHops > 0) app.set('trust proxy', trustProxyHops);

if (process.env.NODE_ENV === 'production' && !process.env.PROXY_SHARED_SECRET) {
    console.warn('PROXY_SHARED_SECRET is not set: rate limits will treat every visitor behind the Cloudflare Worker as one.');
}

// Surface a missing or invalid Paystack setting in the logs at deploy time, not at a customer's checkout.
try {
    getPaystackCheckoutConfig();
} catch (error) {
    console.error('Paystack checkout is misconfigured:', error.message);
}

app.use(helmet());
app.use(cors({
    origin: (origin, callback) => callback(null, !origin || allowedOrigins.includes(origin)),
    credentials: true,
    methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
}));
app.use(
    '/api-docs',
    helmet({ contentSecurityPolicy: false }),
    swaggerUi.serve,
    swaggerUi.setup(openApiSpec)
);
app.get('/api-docs.json', helmet({ contentSecurityPolicy: false }), (req, res) => {
    res.json(openApiSpec);
});
app.use(helmet());
app.post(
    '/payments/paystack/webhook',
    express.raw({ type: 'application/json', limit: '64kb' }),
    handlePaystackWebhook
);
app.use(express.json({ limit: '16kb' }));
app.use(express.urlencoded({ extended: false, limit: '16kb' }));
app.use(cookieParser());

app.get('/health', (req, res) => res.status(200).json({ status: 'ok' }));
app.use('/auth', authRoutes);
app.use('/experiences', experienceRoutes);
app.use('/payments', paymentRoutes);

app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    console.error('Unhandled request error:', error);
    return res.status(500).json({
        status: 'error',
        message: 'An unexpected server error occurred. Please try again later.',
    });
});

let server;

async function startServer() {
    await connectDB();
    server = app.listen(port, () => {
        console.log(`Server running on port ${port}`);
    });
}

async function shutdown(signal) {
    console.log(`${signal} received. Shutting down gracefully.`);
    if (server) {
        await new Promise((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
        });
    }
    await disconnectDB();
    process.exit(0);
}

startServer().catch((error) => {
    console.error('Unable to start server:', error);
    process.exitCode = 1;
});

process.once('SIGINT', () => shutdown('SIGINT').catch((error) => {
    console.error('Shutdown failed:', error);
    process.exit(1);
}));
process.once('SIGTERM', () => shutdown('SIGTERM').catch((error) => {
    console.error('Shutdown failed:', error);
    process.exit(1);
}));
