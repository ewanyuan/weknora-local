import newSystem from '@/new-system.json'
import {get,put,post,getDown} from '@/utils/request'

export interface Message {id:string;time:string;speaker:string;text:string;context?:boolean;image_path?:string;image_source_path?:string;image_quality?:string;image_width?:number;image_height?:number;image_first_frame_only?:boolean;coverage_gaps:string[]}
export interface Card {id:string;title:string;summary:string;why_keep:string;suggested_action?:string;category:string;tier:string;first_time:string;last_time:string;knowledgeId?:string;tags:string[];read?:boolean;disposition?:string;note?:string;revision?:number;pictures?:Message[];evidence?:Message[]}
export interface Summary {group:string;cards:number;messages:number;images:number;following:number;unread:number;unreadImportant:number;latestMessage:string;exportedAt:string}
export interface Highlight {id:string;target:string;start:number;end:number;quote:string;color:'yellow'|'green'|'blue'|'pink';note:string;cardId:string;title:string;time:string;revision:number;archived:boolean;updatedAt:string}
export interface Passage {target:string;start:number;end:number;quote:string;cardId:string;x:number;y:number}
export type ReaderAction='explain'|'concepts'|'example'|'verify'
export interface ReadingHelp {action:ReaderAction;text:string;model:string;createdAt:string;cached:boolean;usage:Record<string,number>}
const base='/api/v1/group-plaza'
export function summary(kb:string){return get<Summary>(`${base}/summary?kb=${encodeURIComponent(newSystem.referenceKB)}`)}
export function cards(kb:string,mode:string,q:string,tag:string,page:number){return get<{items:Card[];total:number;page:number}>(`${base}/cards?${new URLSearchParams({kb:newSystem.referenceKB,mode,q,tag,page:String(page)})}`)}
export function messages(kb:string,q:string,page:number){return get<{items:Message[];total:number;page:number}>(`${base}/messages?${new URLSearchParams({kb:newSystem.referenceKB,q,page:String(page)})}`)}
export function card(kb:string,id:string){return get<Card>(`${base}/cards/${id}?kb=${encodeURIComponent(newSystem.referenceKB)}`)}
export function tags(kb:string){return get<{tags:string[]}>(`${base}/tags?kb=${encodeURIComponent(newSystem.referenceKB)}`)}
export function feedback(kb:string,id:string,input:object){return put<Card>(`${base}/cards/${id}?kb=${encodeURIComponent(newSystem.referenceKB)}`,input)}
export function media(kb:string,name:string){return getDown(`${base}/media/${encodeURIComponent(name)}?kb=${encodeURIComponent(newSystem.referenceKB)}`)}
export function highlights(kb:string){return get<{items:Highlight[]}>(`${base}/highlights?kb=${encodeURIComponent(newSystem.referenceKB)}&archived=1`)}
export function highlight(kb:string,id:string,input:object){return put<Highlight>(`${base}/highlights/${id}?kb=${encodeURIComponent(newSystem.referenceKB)}`,input)}
export function reader(kb:string,input:object){return post<ReadingHelp>(`${base}/reader?kb=${encodeURIComponent(newSystem.referenceKB)}`,input,{timeout:110000})}
export interface JianghuOldCard {prefix:string;id?:string;title?:string}
export interface JianghuCard {id:string;date:string;index:number;category:string;grade:string;title:string;deadline:string;story:string;verdict:string;stuck:string;links:string[];sect:string;source:string;old_card_ids:string[];old_cards:JianghuOldCard[];message_ids:string[];disposition:string;read:boolean;note:string;tags:string[];revision:number;updatedAt?:string}
export interface JianghuDate {date:string;cards:number;data_range_note?:string;error?:boolean}
export interface JianghuDay {date:string;data_range_note:string;cards:JianghuCard[]}
export function jianghuDates(kb:string){return get<{dates:JianghuDate[]}>(`${base}/jianghu/dates?kb=${encodeURIComponent(newSystem.referenceKB)}`)}
export function jianghuDay(kb:string,date:string){return get<JianghuDay>(`${base}/jianghu?${new URLSearchParams({kb:newSystem.referenceKB,date})}`)}
export function jianghuFeedback(kb:string,id:string,input:object){return put<JianghuCard>(`${base}/jianghu/cards/${encodeURIComponent(id)}?kb=${encodeURIComponent(newSystem.referenceKB)}`,input)}
