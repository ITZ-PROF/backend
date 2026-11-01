import express from 'express'


const router = express.Router()



router.get('/login', (req, res)=>{
    res.json('loging api route');
})


export default router;