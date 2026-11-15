import { useToast } from "./feedbackContext.js";

/*
| Member 7 - a button that explains itself when it can't be used.
|
| A normal disabled button ignores clicks, so the user never learns why it is
| greyed out. With `disabledReason` set, this button looks disabled but, when
| clicked, shows a warning popup with the reason instead of doing anything.
| `busy` (an action already running) still disables it the normal way.
|
|   <ExplainedButton className="button primary" disabledReason={reason} onClick={submit}>
|     Submit
|   </ExplainedButton>
*/
function ExplainedButton({
  disabledReason,
  busy = false,
  onClick,
  className = "",
  type = "button",
  warningTitle = "Not available right now",
  children,
  ...rest
}) {
  const toast = useToast();
  const blocked = Boolean(disabledReason);

  function handleClick(event) {
    if (blocked) {
      event.preventDefault();
      toast.warning(disabledReason, warningTitle);
      return;
    }

    onClick?.(event);
  }

  return (
    <button
      {...rest}
      type={blocked ? "button" : type}
      className={`${className}${blocked ? " is-disabled" : ""}`}
      aria-disabled={blocked || undefined}
      disabled={busy}
      title={blocked ? disabledReason : rest.title}
      onClick={handleClick}
    >
      {children}
    </button>
  );
}

export default ExplainedButton;
