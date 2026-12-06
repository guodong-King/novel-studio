// 不推测“过了几天”或不同历法的先后。同一日期内，模糊时段用区间，
// 只有两个区间的次序确定时才报错；“初九晨”等简写继承同历法的年月。
type Moment={calendar:string;year:number;month:number;day:number;low:number;high:number};
function number(s:string):number{
  if(/^\d+$/.test(s))return Number(s);
  const digits="零一二三四五六七八九",v=(x:string)=>x==="两"?2:digits.indexOf(x);
  if(s.includes("百")){const [a,b]=s.split("百");return (a?v(a):1)*100+(b?number(b.replace(/^零/,"")):0);}
  if(s.includes("十")){const [a,b]=s.split("十");return (a?v(a):1)*10+(b?v(b):0);}
  return [...s].reduce((n,c)=>n*10+v(c),0);
}
function moment(input:string|null,prior?:Moment):Moment|undefined {
  if(!input)return;
  const text=input.trim(),date=text.split(/[，,]/,1)[0];
  const relative=/^第\s*([一二三四五六七八九十百\d]+)\s*[天日]/.exec(text);
  const iso=/^(\d{4})-(\d\d?)-(\d\d?)(?=$|[ T，,])/.exec(text);
  const day=/^(?:(.*?)([零一二三四五六七八九十\d]+)年)?(?:(正|冬|腊|[一二三四五六七八九十\d]+)月)?(?:初)?([一二三四五六七八九十\d]+)(?:日|号)?/.exec(date);
  let calendar:string,year:number,month:number,d:number;
  if(iso){calendar="公历";year=+iso[1];month=+iso[2];d=+iso[3];}
  else if(relative){calendar="相对天数";year=0;month=0;d=number(relative[1]);}
  else if(day){
    calendar=day[1]||prior?.calendar||"书内历";year=day[2]?number(day[2]):prior?.year??0;
    month=day[3]?({正:1,冬:11,腊:12}[day[3]]??number(day[3])):prior?.month??0;d=number(day[4]);
    if(!month && !day[0].includes("日") && !date.includes("初"))return;
  }else return;
  if(month>12||d<1||!relative&&d>31)return;
  let low=0,high=1439;
  const hm=/(\d{1,2}):(\d{2})/.exec(text);
  const cn=/([零一二两三四五六七八九十\d]+)[点时](一刻|三刻|半|[零一二三四五六七八九十\d]+分?)?/.exec(text);
  if(hm || cn){
    let h=hm?+hm[1]:number(cn![1]);const sub=cn?.[2]??"";
    const m=hm?+hm[2]:sub==="半"?30:sub==="一刻"?15:sub==="三刻"?45:sub?number(sub.replace(/分$/,"")):0;
    if(!hm && /下午|傍晚|晚上|夜里/.test(text)&&h<12)h+=12;
    if(h>23||m>59)return;
    low=high=h*60+m;
  }else{
    const times:[RegExp,number,number][]=[[/正午稍后/,721,779],[/正午/,720,720],[/凌晨/,0,299],[/清晨|晨|黎明/,300,479],[/上午/,480,719],[/下午/,780,1049],[/傍晚|黄昏/,1050,1139],[/夜|晚/,1140,1439]];
    const range=times.find(([pattern])=>pattern.test(text));if(range)[,low,high]=range;
  }
  const base=((year*13+month)*32+d)*1440;
  return {calendar,year,month,day:d,low:base+low,high:base+high};
}
export type StoryTime={场景:string;开始:string|null;结束:string|null;备注?:string};
export function timeConflicts(rows:StoryTime[]){
  const issues:{scene:string;problem:string;basis:string}[]=[];
  let previous:{start:Moment;row:StoryTime}|undefined,latestEnd:{end:Moment;row:StoryTime}|undefined;
  for(const row of rows){
    if(row.备注?.includes("回忆"))continue;
    const start=moment(row.开始,previous?.start);
    if(!start)continue;
    const end=moment(row.结束,start);
    if(end && end.calendar===start.calendar && end.high<start.low)
      issues.push({scene:row.场景,problem:"本场结束早于开始",basis:row.开始+" → "+row.结束});
    if(previous && previous.start.calendar===start.calendar && start.high<previous.start.low)
      issues.push({scene:row.场景,problem:"故事时间倒流",basis:previous.row.场景+" "+previous.row.开始+" → "+row.场景+" "+row.开始});
    else if(latestEnd && latestEnd.end.calendar===start.calendar && start.high<latestEnd.end.low)
      issues.push({scene:row.场景,problem:"本场开始与前场时间重叠",basis:latestEnd.row.场景+" 结束于 "+latestEnd.row.结束+"，本场开始于 "+row.开始});
    previous={start,row};
    if(end && (!latestEnd||end.calendar!==latestEnd.end.calendar||end.low>=latestEnd.end.low))latestEnd={end,row};
  }
  return issues;
}
