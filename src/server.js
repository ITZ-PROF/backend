import express from 'express'
import authRoutes from './routes/authRoutes.js';

const app = express();

const port =  5000;

app.use('/user', authRoutes)

app.listen(port, ()=>{
    console.log(`Server running on port ${port}`)
})