import { createContext, useContext } from "react";

export const FeedbackContext = createContext(null);

function useFeedback() {
  const context = useContext(FeedbackContext);

  if (!context) {
    throw new Error("Wrap the app in <FeedbackProvider> to use toasts and confirm dialogs.");
  }

  return context;
}

/*
| const toast = useToast();
| toast.success("Saved");  toast.error("Could not save");  toast.info(...)  toast.warning(...)
| toast.error(error) also accepts an axios/Error object and shows its message.
*/
export function useToast() {
  return useFeedback().toast;
}

/*
| const confirm = useConfirm();
| if (!(await confirm({ title, message, confirmLabel, tone: "danger" }))) return;
| A message with only an OK button: confirm({ title, message, confirmLabel: "OK", hideCancel: true })
*/
export function useConfirm() {
  return useFeedback().confirm;
}
