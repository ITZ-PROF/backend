import express from 'express'


const router = express.Router()



router.get('/login', (req, res)=>{
    res.json('loging api route');
})
router.post('/signup', (req, res)=>{
    res.json('signup api route');
})


export default router;