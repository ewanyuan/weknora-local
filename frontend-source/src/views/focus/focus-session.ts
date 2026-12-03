import type {FocusSession} from './use-native-focus'
export function focusTaskIds(session:FocusSession|null|undefined):string[]{return session?.taskIds||(session?.taskId?[session.taskId]:[])}
export function focusTaskTitles(session:FocusSession|null|undefined):string[]{return session?.taskTitles||(session?.taskId?[session.taskTitle]:[])}
