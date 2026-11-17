import express from 'express'
import {config} from 'dotenv'
import {connectDB, disconnectDB} from './config/db.js'
import cors from 'cors'

//import routes
import authRoutes from './routes/authRoutes.js';


config();
connectDB();

const app = express();

//body parsing middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use(cors({
    origin: 'http://localhost:3000',
    credentials: true,
}))

const port =  5000;

app.use('/auth', authRoutes)

app.listen(port, ()=>{
    console.log(`Server running on port ${port}`)
})


process.on("unhandledRejection", (err, promise) => {
    console.log(`Logged Error: ${err.message}`);
    server.close(async () => {
        await disconnectDB();
        process.exit(1);
    });
});

process.on("uncaughtException", async (err) => {
    console.log(`Logged Error: ${err.message}`);
        await disconnectDB();
        process.exit(1);
});

process.on("SIGTERM", async () => {
    console.log("SIGTERM received. Shutting down gracefully.");
    server.close(async () => {
        await disconnectDB();
        process.exit(1);
    });
})