import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { prisma } from '../db';
const router = Router();
const loginSchema = z.object({ email: z.string().email(), password: z.string().min(8) });
// Owner bootstrap: set ALLOW_OWNER_SETUP=true only for initial local setup; disable afterwards.
router.post('/setup-owner', async (req, res) => {
  if (process.env.ALLOW_OWNER_SETUP !== 'true') return res.status(403).json({ error: 'Owner setup is disabled' });
  const parsed = z.object({name:z.string().min(2),email:z.string().email(),password:z.string().min(12)}).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({error:parsed.error.flatten()});
  const exists = await prisma.user.count();
  if (exists) return res.status(409).json({error:'An account already exists'});
  const passwordHash = await bcrypt.hash(parsed.data.password, 12);
  const user = await prisma.user.create({data:{...parsed.data,passwordHash,role:'OWNER'},select:{id:true,name:true,email:true,role:true}});
  res.status(201).json(user);
});
router.post('/login', async (req,res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({error:parsed.error.flatten()});
  const user = await prisma.user.findUnique({where:{email:parsed.data.email}});
  if (!user || !user.active || !(await bcrypt.compare(parsed.data.password,user.passwordHash))) return res.status(401).json({error:'Invalid email or password'});
  const token = jwt.sign({id:user.id,role:user.role},process.env.JWT_SECRET!,{expiresIn:'12h'});
  res.json({token,user:{id:user.id,name:user.name,email:user.email,role:user.role}});
});
export default router;
