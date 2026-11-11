import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db';
const router = Router();
const schema = z.object({name:z.string().min(2),company:z.string().optional(),phone:z.string().optional(),email:z.string().email().optional().or(z.literal('')),website:z.string().optional(),address:z.string().optional(),city:z.string().optional(),serviceInterest:z.string().optional(),division:z.enum(['DIGITAL_SOLUTIONS','NETWORK_INFRASTRUCTURE','BILLING_SAAS']).optional(),source:z.enum(['GOOGLE_MAPS','WEBSITE','REFERRAL','WHATSAPP','PHONE','LINKEDIN','OTHER']).optional(),status:z.enum(['NEW','CONTACTED','QUALIFIED','PROPOSAL','WON','LOST']).optional(),estimatedValue:z.coerce.number().nonnegative().optional(),notes:z.string().optional(),nextFollowUp:z.coerce.date().optional(),assignedToId:z.string().optional()});
router.get('/', async (req,res) => {
 const page=Math.max(1,Number(req.query.page)||1), limit=Math.min(100,Math.max(1,Number(req.query.limit)||20));
 const q=String(req.query.q||'').trim(); const status=String(req.query.status||'');
 const where:any={...(status?{status}:{}),...(q?{OR:[{name:{contains:q,mode:'insensitive'}},{company:{contains:q,mode:'insensitive'}},{phone:{contains:q}}]}:{})};
 const [items,total]=await Promise.all([prisma.lead.findMany({where,skip:(page-1)*limit,take:limit,orderBy:{createdAt:'desc'},include:{assignedTo:{select:{id:true,name:true}}}}),prisma.lead.count({where})]);
 res.json({items,total,page,limit,totalPages:Math.ceil(total/limit)});
});
router.post('/', async(req,res)=>{const p=schema.safeParse(req.body);if(!p.success)return res.status(400).json({error:p.error.flatten()});const d:any={...p.data,createdById:req.user!.id};if(d.email==='')delete d.email;const lead=await prisma.lead.create({data:d});res.status(201).json(lead)});
router.get('/:id',async(req,res)=>{const lead=await prisma.lead.findUnique({where:{id:req.params.id},include:{tasks:true,customer:true}});if(!lead)return res.status(404).json({error:'Lead not found'});res.json(lead)});
router.patch('/:id',async(req,res)=>{const p=schema.partial().safeParse(req.body);if(!p.success)return res.status(400).json({error:p.error.flatten()});try{const lead=await prisma.lead.update({where:{id:req.params.id},data:p.data});res.json(lead)}catch{return res.status(404).json({error:'Lead not found'})}});
router.delete('/:id',async(req,res)=>{try{await prisma.lead.delete({where:{id:req.params.id}});res.status(204).send()}catch{return res.status(404).json({error:'Lead not found'})}});
export default router;
