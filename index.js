require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const {google} = require('googleapis');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const TZ = 'Africa/Kigali';
const SHEET_ID = process.env.GOOGLE_SHEET_ID;
const JWT_SECRET = process.env.JWT_SECRET;
const INITIAL_PASSWORD = process.env.INITIAL_PASSWORD || 'Admin2026';
const workers = [
  {username:'aimable', name:'IRADUHA HIMBAZWA AIMABLE', position:'Technician', rate:7000},
  {username:'shema', name:'SHEMA SAMUEL', position:'Helper', rate:3500}
];
const headers = {
  WORKERS_ATTENDANCE:['Record ID','Username','Full Name','Position','Attendance Date','Attendance Status','Absence Reason','Submission Timestamp','Daily Rate','Daily Earnings','Last Updated','Updated By'],
  PAYROLL:['Worker Name','Position','Month','Total Present Days','Total Absent Days','Daily Rate','Total Earnings','Payroll Status'],
  REMINDER_LOG:['Worker Username','Worker Name','Reminder Date','Reminder Time','Reminder Channel','Delivery Status'],
  AUDIT_LOG:['Record ID','Action','Previous Value','New Value','Reason','Updated By','Timestamp'],
  USERS:['Username','Full Name','Position','Role','Password Hash','Daily Rate','Must Change Password','Active']
};
let sheetsApi;
function sheets() {
  if (sheetsApi) return sheetsApi;
  if (!SHEET_ID || !process.env.GOOGLE_SERVICE_ACCOUNT_JSON) throw new Error('Google Sheets is not configured. Set GOOGLE_SHEET_ID and GOOGLE_SERVICE_ACCOUNT_JSON.');
  const credentials = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
  const auth = new google.auth.GoogleAuth({credentials, scopes:['https://www.googleapis.com/auth/spreadsheets']});
  sheetsApi = google.sheets({version:'v4',auth});
  return sheetsApi;
}
async function values(range) {
  const r = await sheets().spreadsheets.values.get({spreadsheetId:SHEET_ID,range});
  return r.data.values || [];
}
async function append(tab,row) {
  await sheets().spreadsheets.values.append({spreadsheetId:SHEET_ID,range:`'${tab}'!A:Z`,valueInputOption:'USER_ENTERED',insertDataOption:'INSERT_ROWS',requestBody:{values:[row]}});
}
async function update(tab,range,row) {
  await sheets().spreadsheets.values.update({spreadsheetId:SHEET_ID,range:`'${tab}'!${range}`,valueInputOption:'USER_ENTERED',requestBody:{values:[row]}});
}
async function ensureSheets() {
  const meta = await sheets().spreadsheets.get({spreadsheetId:SHEET_ID});
  const existing = new Set(meta.data.sheets.map(s=>s.properties.title));
  const requests = Object.keys(headers).filter(n=>!existing.has(n)).map(title=>({addSheet:{properties:{title}}}));
  if(requests.length) await sheets().spreadsheets.batchUpdate({spreadsheetId:SHEET_ID,requestBody:{requests}});
  for(const [tab,head] of Object.entries(headers)) {
    const current = await values(`'${tab}'!A1:Z1`);
    if(!current.length) await update(tab,'A1',head);
  }
  const users = await values("'USERS'!A2:H");
  const existingUsers = new Set(users.map(r=>String(r[0])));
  const seed = [{username:'admin',name:'Administrator',position:'Management',role:'ADMIN',rate:0},...workers.map(w=>({...w,role:'WORKER'}))];
  for(const u of seed) if(!existingUsers.has(u.username)) {
    await append('USERS',[u.username,u.name,u.position,u.role,await bcrypt.hash(INITIAL_PASSWORD,12),u.rate,true,true]);
  }
}
function auth(req,res,next) {
  try {
    const token=(req.headers.authorization||'').replace(/^Bearer\s+/i,'');
    req.user=jwt.verify(token,JWT_SECRET);
    next();
  } catch { res.status(401).json({error:'Please sign in again.'}); }
}
function admin(req,res,next){ if(req.user.role!=='ADMIN') return res.status(403).json({error:'Administrator access required.'}); next(); }
app.use(helmet({contentSecurityPolicy:false}));
app.use(cors({origin:true}));
app.use(express.json({limit:'1mb'}));
app.use('/api/login',rateLimit({windowMs:15*60*1000,max:20,standardHeaders:true,legacyHeaders:false}));
app.use(express.static(path.join(__dirname,'../public')));
app.get('/api/health',(req,res)=>res.json({ok:true,service:'CARTEL Workforce Portal'}));
app.post('/api/login',async(req,res)=>{
  try {
    const username=String(req.body.username||'').trim().toLowerCase(), password=String(req.body.password||'');
    const rows=await values("'USERS'!A2:H");
    const u=rows.find(r=>String(r[0]).toLowerCase()===username && String(r[7]).toLowerCase()!=='false');
    if(!u || !(await bcrypt.compare(password,String(u[4])))) return res.status(401).json({error:'Invalid username or password.'});
    const payload={username:u[0],name:u[1],position:u[2],role:u[3],rate:Number(u[5])||0,mustChange:String(u[6]).toLowerCase()==='true'};
    const token=jwt.sign(payload,JWT_SECRET,{expiresIn:'8h'});
    res.json({token,user:payload});
  } catch(e){res.status(500).json({error:e.message});}
});
app.post('/api/password',auth,async(req,res)=>{
  try{
    const old=String(req.body.oldPassword||''), next=String(req.body.newPassword||'');
    if(next.length<10) return res.status(400).json({error:'New password must contain at least 10 characters.'});
    const rows=await values("'USERS'!A2:H"), idx=rows.findIndex(r=>r[0]===req.user.username);
    if(idx<0 || !(await bcrypt.compare(old,String(rows[idx][4])))) return res.status(400).json({error:'Current password is incorrect.'});
    await update('USERS',`E${idx+2}:G${idx+2}`,[await bcrypt.hash(next,12),Number(rows[idx][5])||0,false]);
    res.json({ok:true});
  }catch(e){res.status(500).json({error:e.message});}
});
app.post('/api/attendance',auth,async(req,res)=>{
  try{
    if(req.user.role!=='WORKER') return res.status(403).json({error:'Only workers can submit attendance.'});
    const status=String(req.body.status||'').toUpperCase(), reason=String(req.body.reason||'').trim();
    if(!['PRESENT','ABSENT'].includes(status)) return res.status(400).json({error:'Choose YES or NO.'});
    if(status==='ABSENT'&&!reason) return res.status(400).json({error:'An absence reason is required.'});
    const today=new Intl.DateTimeFormat('en-CA',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const rows=await values("'WORKERS_ATTENDANCE'!A2:L");
    if(rows.some(r=>r[1]===req.user.username && String(r[4])===today)) return res.status(409).json({error:'Attendance already submitted for today.'});
    const earnings=status==='PRESENT'?req.user.rate:0, now=new Date().toISOString();
    await append('WORKERS_ATTENDANCE',[require('crypto').randomUUID(),req.user.username,req.user.name,req.user.position,today,status,status==='ABSENT'?reason:'',now,req.user.rate,earnings,now,req.user.username]);
    res.json({ok:true,status,date:today,earnings});
  }catch(e){res.status(500).json({error:e.message});}
});
app.get('/api/dashboard',auth,async(req,res)=>{
  try{
    const rows=await values("'WORKERS_ATTENDANCE'!A2:L");
    const all=rows.map(r=>({id:r[0],username:r[1],name:r[2],position:r[3],date:String(r[4]||''),status:r[5],reason:r[6]||'',submitted:r[7]||'',rate:Number(r[8])||0,earnings:Number(r[9])||0})).filter(r=>req.user.role==='ADMIN'||r.username===req.user.username).sort((a,b)=>b.date.localeCompare(a.date));
    const today=new Intl.DateTimeFormat('en-CA',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    if(req.user.role==='ADMIN'){
      const team=workers.map(w=>{const r=all.find(x=>x.username===w.username&&x.date===today);return {...w,status:r?r.status:'NOT SUBMITTED',reason:r?r.reason:'',earnings:r?r.earnings:0};});
      return res.json({user:req.user,today,workers:team,records:all,summary:{present:team.filter(x=>x.status==='PRESENT').length,absent:team.filter(x=>x.status==='ABSENT').length,pending:team.filter(x=>x.status==='NOT SUBMITTED').length,payroll:team.reduce((s,x)=>s+x.earnings,0)}});
    }
    const todayRecord=all.find(r=>r.date===today)||null, present=all.filter(r=>r.status==='PRESENT');
    res.json({user:req.user,today,todayRecord,records:all,summary:{present:present.length,absent:all.filter(r=>r.status==='ABSENT').length,earnings:present.reduce((s,r)=>s+r.earnings,0)}});
  }catch(e){res.status(500).json({error:e.message});}
});
app.post('/api/admin/correct',auth,admin,async(req,res)=>{
  try{
    const {id,status,reason}=req.body;
    if(!reason||!['PRESENT','ABSENT'].includes(status)) return res.status(400).json({error:'Valid status and correction reason are required.'});
    const rows=await values("'WORKERS_ATTENDANCE'!A2:L"), idx=rows.findIndex(r=>r[0]===id);
    if(idx<0) return res.status(404).json({error:'Attendance record not found.'});
    const r=rows[idx], old=r[5], rate=Number(r[8])||0, now=new Date().toISOString();
    await update('WORKERS_ATTENDANCE',`F${idx+2}:L${idx+2}`,[status,status==='ABSENT'?reason:'',r[7],rate,status==='PRESENT'?rate:0,now,req.user.username]);
    await append('AUDIT_LOG',[id,'ATTENDANCE_CORRECTION',old,status,reason,req.user.username,now]);
    res.json({ok:true});
  }catch(e){res.status(500).json({error:e.message});}
});
app.get('/api/reminders',auth,admin,async(req,res)=>{
  try{res.json({records:await values("'REMINDER_LOG'!A2:F")});}catch(e){res.status(500).json({error:e.message});}
});
app.get('*',(req,res)=>res.sendFile(path.join(__dirname,'../public/index.html')));
(async()=>{
  if(!JWT_SECRET){console.error('Missing JWT_SECRET. Copy .env.example to .env and configure secrets.');process.exit(1);}
  try{await ensureSheets();app.listen(PORT,()=>console.log(`CARTEL portal listening on ${PORT}`));}
  catch(e){console.error('Startup failed:',e.message);process.exit(1);}
})();
