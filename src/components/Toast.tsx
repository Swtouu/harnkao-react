import { useToastStore } from '../store/toastStore'

export default function Toast() {
  const { message, visible, action, hide } = useToastStore()

  return (
    <div className={`toast${visible ? ' show' : ''}`} role="status" aria-live="polite">
      {message}
      {action && visible && (
        <button
          type="button"
          className="toast-action"
          onClick={() => { action.onClick(); hide() }}
        >{action.label}</button>
      )}
    </div>
  )
}
