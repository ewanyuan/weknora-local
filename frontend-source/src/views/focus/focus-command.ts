import type { FocusAction } from './use-native-focus'
// Editors keep the revision at which their draft was opened, even when polling
// has already read a newer revision from another tab.
export function focusCommand(action:FocusAction,currentRevision:number,requestId:string):FocusAction{
 return {...action,requestId,expectedRevision:action.expectedRevision??currentRevision}
}
