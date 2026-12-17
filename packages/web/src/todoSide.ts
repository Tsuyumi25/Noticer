import { ref } from 'vue'

/** Which side the home shows; kept while other pages are open, so coming back finds it as it was left. */
export const onTodo = ref(false)

/** Whether the home's corner button is on screen, for the undo bar to keep clear of it. */
export const cornerShown = ref(false)
