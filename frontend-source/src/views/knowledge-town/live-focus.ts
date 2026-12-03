export type LiveFocus={state:'focusing'|'idle'|'unknown';endsAt:number;checkedAt:number;serverNow:number;source:'focus-todo'|'weknora';error:string}
// A missed poll must not leave a farmer working indefinitely.
export function focusView(status:LiveFocus|null,now:number){
  if(!status)return {working:false,seconds:0,label:'正在连接专注清单'}
  const fresh=now-status.checkedAt>=-2000&&now-status.checkedAt<=15000
  if(!fresh||status.state==='unknown')return {working:false,seconds:0,label:'专注状态暂未连上'}
  const seconds=Math.max(0,Math.ceil((status.endsAt-now)/1000)),working=status.state==='focusing'&&seconds>0
  return {working,seconds:working?seconds:0,label:working?'正在专注':'休息中'}
}
export function focusClock(seconds:number){const minutes=Math.floor(seconds/60);return `${String(minutes).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`}
