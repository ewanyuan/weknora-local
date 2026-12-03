import {inject,type InjectionKey,type ComputedRef} from 'vue'
import type {useNativeFocus} from './use-native-focus'
export type FocusContext={kb:ComputedRef<string>;session:ComputedRef<string>;model:ReturnType<typeof useNativeFocus>;openFocus:()=>void}
export const focusContextKey:InjectionKey<FocusContext>=Symbol('native-focus-context')
export function useFocusContext(){const context=inject(focusContextKey);if(!context)throw Error('Focus context is unavailable');return context}
