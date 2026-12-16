export default function Switch({ checked, onChange, disabled, label }: {
  checked: boolean
  onChange: (value: boolean) => void
  disabled?: boolean
  label?: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={`switch${checked ? ' on' : ''}`}
      onClick={e => { e.stopPropagation(); onChange(!checked) }}
    />
  )
}
