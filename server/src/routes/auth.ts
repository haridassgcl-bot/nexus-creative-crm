import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { prisma } from '../db';

const router = Router();
const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

// Owner bootstrap: Automatically allowed for the very first account.
// Locked down as soon as any account exists.
router.post('/setup-owner', async (req, res) => {
  const parsed = z
    .object({
      name: z.string().min(2),
      email: z.string().email(),
      password: z.string().min(8),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  try {
    const userCount = await prisma.user.count();
    // If an account already exists and ALLOW_OWNER_SETUP is not 'true', block setup
    if (userCount > 0 && process.env.ALLOW_OWNER_SETUP !== 'true') {
      return res.status(409).json({
        error: 'An account already exists. Setup endpoint is disabled for security.',
      });
    }

    const passwordHash = await bcrypt.hash(parsed.data.password, 12);
    const user = await prisma.user.create({
      data: {
        name: parsed.data.name,
        email: parsed.data.email,
        passwordHash,
        role: 'OWNER',
      },
      select: { id: true, name: true, email: true, role: true },
    });

    res.status(201).json(user);
  } catch (err: any) {
    console.error('Database error in /setup-owner:', err);
    res.status(500).json({
      error: 'Database error: unable to connect to PostgreSQL. Check DATABASE_URL.',
      details: err.message,
    });
  }
});

router.post('/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  try {
    const user = await prisma.user.findUnique({
      where: { email: parsed.data.email },
    });

    if (
      !user ||
      !user.active ||
      !(await bcrypt.compare(parsed.data.password, user.passwordHash))
    ) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const token = jwt.sign(
      { id: user.id, role: user.role },
      process.env.JWT_SECRET || 'nexus-default-jwt-secret-key-32ch',
      { expiresIn: '12h' }
    );

    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (err: any) {
    console.error('Database error in /login:', err);
    res.status(500).json({
      error: 'Database error: unable to connect to PostgreSQL. Check DATABASE_URL.',
      details: err.message,
    });
  }
});

export default router;
