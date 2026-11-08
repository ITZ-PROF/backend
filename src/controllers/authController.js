import {prisma} from '../config/db.js'
import bcrypt from 'bcryptjs'
import {generateToken} from '../utils/generateToken.js'

const registerUser = async (req, res) => {
    const {name , email, password } = req.body;
    
     //check if user already exists
    const userExist = await prisma.user.findUnique({
        where: {
            email: email
        }
    });

    if(userExist){
        return res.status(400).json({message: 'User email already exists'});
    }

    // hash password
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    //create user
    const user = await prisma.user.create({
        data: {
            name: name ,
            email : email,
            password: hashedPassword
        }
     
    });

    res.status(201).json({
        
        status: 'success',
        data: {
            user: {
                id: user.id,
                name: name,
                email:email
            }
        },
        
    });

}

//login user
const loginUser = async (req, res) => {
    const {email, password} = req.body;
    const user = await prisma.user.findUnique({
        where: {
            email: email
        }
    });

    if(!user){
        return res.status(400).json(
            {message: 'invalid email or password'});
    }


    //verify password
    const isMatch = await bcrypt.compare(password, user.password);

    if(!isMatch){
        return res.status(400).json(
            {message: 'invalid email or password'});
    }

    //generate jwt token
    const token = generateToken(user.id);

    res.status(201).json({
        
        status: 'success',
        data: {
            user: {
                id: user.id,
                email:email,
                password: user.password
            }
        },
        token
    });


}

export { registerUser, loginUser } 