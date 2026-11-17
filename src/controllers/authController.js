import {prisma} from '../config/db.js'
import bcrypt from 'bcryptjs'
import {generateToken} from '../utils/generateToken.js'

const registerUser = async (req, res) => {
    try {
        const { email, fullName, password } = req.body ?? {};

        if (
            typeof email !== 'string' || !email.trim() ||
            typeof fullName !== 'string' || !fullName.trim() ||
            typeof password !== 'string' || !password
        ) {
            return res.status(400).json({
                status: 'fail',
                message: 'Please provide your full name, a valid email address, and a password.'
            });
        }

        const userExist = await prisma.user.findUnique({
            where: { email }
        });

        if (userExist) {
            return res.status(409).json({
                status: 'fail',
                message: 'An account with this email already exists.'
            });
        }

        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        const user = await prisma.user.create({
            data: {
                fullName,
                email,
                password: hashedPassword
            }
        });

        const token = generateToken(user.id, res);

        return res.status(201).json({
            status: 'success',
            data: {
                user: {
                    id: user.id,
                    name: fullName,
                    email
                }
            },
            token
        });
    } catch (error) {
        if (error?.code === 'P2002') {
            return res.status(409).json({
                status: 'fail',
                message: 'An account with this email already exists.'
            });
        }

        console.error('Unable to register user:', error);
        return res.status(500).json({
            status: 'error',
            message: 'We could not create your account right now. Please try again later.'
        });
    }

}

//login user
const loginUser = async (req, res) => {
    try {
        const { email, password } = req.body ?? {};

        if (
            typeof email !== 'string' || !email.trim() ||
            typeof password !== 'string' || !password
        ) {
            return res.status(400).json({
                status: 'fail',
                message: 'Please provide both your email address and password.'
            });
        }

        const user = await prisma.user.findUnique({
            where: { email }
        });

        if (!user || !(await bcrypt.compare(password, user.password))) {
            return res.status(401).json({
                status: 'fail',
                message: 'The email or password you entered is incorrect.'
            });
        }


        const token = generateToken(user.id, res);

        return res.status(200).json({
            status: 'success',
            data: {
                user: {
                    id: user.id,
                    email
                }
            },
            token
        });
    } catch (error) {
        console.error('Unable to log in user:', error);
        return res.status(500).json({
            status: 'error',
            message: 'We could not log you in right now. Please try again later.'
        });
    }

}

//logout user
const logoutUser = async (req, res) => {
    try {
        res.cookie('jwt', '', {
            httpOnly: true,
            expires: new Date(0)
        });
        return res.status(200).json({
            status: 'success',
            message: 'Logged out successfully'
        });
    } catch (error) {
        console.error('Unable to log out user:', error);
        return res.status(500).json({
            status: 'error',
            message: 'We could not log you out right now. Please try again.'
        });
    }
}

export { registerUser, loginUser, logoutUser };