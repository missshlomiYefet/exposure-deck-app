// Builds the Hebrew RTL deck. C = { logo, month, deckTitle, rows:[[type,company,track,amount]], groups:[{title,sub,amounts,s,f,src}] }
import pptxgen from 'pptxgenjs';
import {loadImage} from '@napi-rs/canvas';

export async function buildDeck(C) {
  const img = await loadImage(C.logo); const ar = img.width/img.height;
  const NAVY='0B2E5C', BLUE='1F6FD1', SKY='5BA4F0', PALE='E8F1FC', MID='9CC7F5', GREY='5A6B80';
  const fmt = n => n.toLocaleString('en-US');
  const R = x => typeof x==='string' ? x.replace(/([0-9][0-9,.%]*)/g,'$1\u200F') : x; // bidi fix
  const sum = a => a.reduce((x,y)=>x+y,0);
  const total = sum(C.rows.map(r=>r[3]));
  const groups = C.groups.map(g=>({...g, amt:sum(g.amounts), has:(g.s!=null && g.f!=null)}));
  if (Math.abs(sum(groups.map(g=>g.amt)) - total) > 0.5) throw new Error('groups do not add up to the rows total');
  const withData = groups.filter(g=>g.has), noData = groups.filter(g=>!g.has);
  const base_ = sum(withData.map(g=>g.amt));
  const wS = sum(withData.map(g=>g.amt*g.s))/base_, wF = sum(withData.map(g=>g.amt*g.f))/base_;
  
  const pr = new pptxgen(); pr.layout='LAYOUT_WIDE'; pr.rtlMode=true;
  const W=13.33; const T={rtlMode:true,align:'right',fontFace:'Arial',lang:'he-IL'};
  function slide(bg){ const s=pr.addSlide(); s.background={color:bg}; const a=s.addText.bind(s); s.addText=(x,o)=>a(R(x),o); return s; }
  function base(title,sub){
    const s=slide('FFFFFF');
    s.addShape(pr.ShapeType.rect,{x:0,y:0,w:W,h:0.18,fill:{color:NAVY},line:{color:NAVY}});
    s.addImage({path:C.logo,x:0.4,y:0.3,h:1.15,w:1.15*ar});
    s.addText(title,{...T,x:2.6,y:0.4,w:10.2,h:0.7,fontSize:32,bold:true,color:NAVY});
    if(sub) s.addText(sub,{...T,x:2.6,y:1.05,w:10.2,h:0.45,fontSize:16,color:GREY});
    s.addShape(pr.ShapeType.line,{x:0.5,y:1.6,w:W-1,h:0,line:{color:SKY,width:2}});
    return s;
  }
  function card(s,label,amt,note){
    s.addShape(pr.ShapeType.roundRect,{x:8.7,y:1.85,w:4.1,h:1.25,fill:{color:NAVY},line:{color:NAVY},rectRadius:0.12});
    s.addText(label,{...T,x:8.9,y:1.9,w:3.7,h:0.35,fontSize:15,color:MID});
    s.addText(fmt(amt)+' ₪',{...T,x:8.9,y:2.2,w:3.7,h:0.55,fontSize:30,bold:true,color:'FFFFFF'});
    s.addText(note,{...T,x:8.9,y:2.72,w:3.7,h:0.33,fontSize:13,color:MID});
  }
  function addBars(s,sv,fv){            // two rounded bars, each = 100%
    const R1=12.8, L1=0.7, BW=R1-L1;
    function bar(y,heading,aName,aVal,bName,aColor){
      const a=+aVal.toFixed(1), b=+(100-a).toFixed(1), by=y+0.55, bh=0.7, rr=0.2, wa=BW*a/100, wb=BW-wa;
      s.addText(heading,{...T,x:L1,y:y,w:BW,h:0.5,fontSize:24,bold:true,color:NAVY});
      s.addShape(pr.ShapeType.roundRect,{x:L1,y:by,w:BW,h:bh,fill:{color:MID},line:{color:MID},rectRadius:rr});
      s.addShape(pr.ShapeType.roundRect,{x:R1-wa,y:by,w:wa,h:bh,fill:{color:aColor},line:{color:'FFFFFF',width:2},rectRadius:rr});
      [[R1-wa,wa,aName,a,'FFFFFF'],[L1,wb,bName,b,NAVY]].forEach(g=>{
        const lab=g[2]+' '+g[3].toFixed(1)+'%';
        if(g[1]>=2.6) s.addText(lab,{...T,align:'center',x:g[0],y:by,w:g[1],h:bh,fontSize:22,bold:true,color:g[4],valign:'middle'});
        else { const cx=g[0]+g[1]/2, bx=Math.max(L1,Math.min(R1-2.6,cx-1.3));
          s.addText(lab,{...T,align:bx===L1?'left':(bx===R1-2.6?'right':'center'),x:bx,y:by+bh+0.03,w:2.6,h:0.4,fontSize:18,bold:true,color:NAVY}); }
      });
    }
    bar(3.2,'חשיפה מנייתית','מניות',sv,'סולידי',NAVY);
    bar(5.0,'חשיפה למט"ח','מט"ח',fv,'שקלי',BLUE);
  }
  // 1. title
  { const s=slide(NAVY);
    s.addShape(pr.ShapeType.roundRect,{x:0.8,y:1.6,w:4.1,h:4.3,fill:{color:'FFFFFF'},line:{color:'FFFFFF'},rectRadius:0.15});
    const lh=3.5; s.addImage({path:C.logo,x:0.8+(4.1-lh*ar)/2,y:1.6+(4.3-lh)/2,h:lh,w:lh*ar});
    s.addShape(pr.ShapeType.rect,{x:12.4,y:1.6,w:0.08,h:4.3,fill:{color:SKY},line:{color:SKY}});
    s.addText(C.deckTitle,{...T,x:5.4,y:2.0,w:6.8,h:1.0,fontSize:44,bold:true,color:'FFFFFF'});
    s.addText('חשיפה לפי מוצר: מניות ומט"ח וסולידי',{...T,x:5.4,y:3.1,w:6.8,h:0.7,fontSize:24,color:MID});
    s.addText('סה"כ צבירה '+fmt(total)+' ₪',{...T,x:5.4,y:4.2,w:6.8,h:0.6,fontSize:22,bold:true,color:'FFFFFF'});
    s.addText('נתוני חשיפה מגמל נט ופנסיה נט בחודש '+C.month,{...T,x:5.4,y:5.2,w:6.8,h:0.5,fontSize:14,color:MID}); }
  // 2. overview table (row height / font shrink with number of rows)
  { const s=base('סקירת המוצרים והצבירות','צבירה נוכחית לפי המוצרים בדוח');
    const n=C.rows.length, rowH=Math.min(0.56,4.9/(n+2)), fs=n>9?13:16;
    const hd={bold:true,color:'FFFFFF',fill:{color:NAVY},align:'right',rtlMode:true,fontFace:'Arial',fontSize:fs,valign:'middle'};
    const c=(t,o={})=>({text:R(String(t)),options:{align:'right',rtlMode:true,lang:'he-IL',fontFace:'Arial',fontSize:fs,color:'1B2A41',valign:'middle',...o}});
    const rows=[[{text:'צבירה נוכחית ₪',options:hd},{text:'מסלול',options:hd},{text:'חברה מנהלת',options:hd},{text:'סוג המוצר',options:hd}]];
    C.rows.forEach((d,i)=>{const f={color:i%2?PALE:'FFFFFF'}; rows.push([c(fmt(d[3]),{bold:true,fill:f}),c(d[2],{fill:f}),c(d[1],{fill:f}),c(d[0],{bold:true,fill:f})]);});
    const tf={color:MID}; rows.push([c(fmt(total),{bold:true,fill:tf}),c('',{fill:tf}),c('',{fill:tf}),c('סה"כ צבירה',{bold:true,fill:tf})]);
    s.addTable(rows,{x:0.8,y:1.95,w:11.7,colW:[2.6,3.4,2.7,3.0],rowH,border:{type:'solid',color:'D3E3F7',pt:1}}); }
  // 3. one slide per group
  const share = a => { const v=a/total*100; return (v<0.1?v.toFixed(2):v.toFixed(1))+'%'; };
  groups.forEach(g=>{
    const s=base(g.title,g.sub);
    card(s,'צבירה',g.amt,'מהתיק '+share(g.amt));
    if(g.has){ addBars(s,g.s,g.f);
      s.addText('מקור הנתונים: '+g.src+' בחודש '+C.month,{...T,x:0.7,y:6.95,w:12,h:0.35,fontSize:11,color:GREY}); }
    else s.addText('לא נמצאו נתוני חשיפה למוצר זה באתר',{...T,x:0.7,y:3.8,w:12,h:0.8,fontSize:26,bold:true,color:GREY});
  });
  // 4. whole-portfolio summary (only products that have exposure data)
  { const s=base('סיכום התיק כולו','ממוצע משוקלל לפי הצבירה בכל המוצרים');
    card(s,'סה"כ צבירה',total,noData.length?'לא כולל מוצרים ללא נתוני חשיפה':'כל המוצרים');
    addBars(s,wS,wF);
    s.addText('חישוב: סכום הצבירות בש"ח כפול אחוז החשיפה של כל מוצר, מחולק בסך הצבירה. נתוני חשיפה מחודש '+C.month+'.'+(noData.length?' חושב על '+fmt(base_)+' ₪ בלבד.':''),{...T,x:0.7,y:6.95,w:12,h:0.35,fontSize:11,color:GREY}); }
  return pr.write({outputType:'nodebuffer'});
  
}
