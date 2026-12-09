import { useId, useState } from 'react'

// Campo de etiquetas: escribís y Enter (o coma) para agregar; sugiere valores ya usados.
export default function TagInput({
  value,
  onChange,
  suggestions = [],
  placeholder,
  chipClass = 'bg-slate-100 text-slate-700',
}: {
  value: string[]
  onChange: (v: string[]) => void
  suggestions?: string[]
  placeholder?: string
  chipClass?: string
}) {
  const [text, setText] = useState('')
  const listId = useId()

  function add(raw: string) {
    const t = raw.trim()
    if (!t) return
    if (!value.some((v) => v.toLowerCase() === t.toLowerCase())) onChange([...value, t])
    setText('')
  }

  const options = suggestions.filter((s) => !value.some((v) => v.toLowerCase() === s.toLowerCase()))

  return (
    <div className="rounded-md border border-brand-line bg-white px-2 py-1.5 focus-within:ring-2 focus-within:ring-brand-orange/40">
      <div className="flex flex-wrap items-center gap-1.5">
        {value.map((v) => (
          <span key={v} className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium ${chipClass}`}>
            {v}
            <button type="button" onClick={() => onChange(value.filter((x) => x !== v))} className="opacity-60 hover:opacity-100" aria-label={'Quitar ' + v}>
              ×
            </button>
          </span>
        ))}
        <input
          list={listId}
          value={text}
          onChange={(e) => {
            const v = e.target.value
            // Elegir una sugerencia del desplegable la agrega directo.
            if (options.includes(v)) add(v)
            else setText(v)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault()
              add(text)
            } else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1))
          }}
          onBlur={() => add(text)}
          placeholder={value.length ? '' : placeholder}
          className="min-w-[120px] flex-1 border-0 bg-transparent px-1 py-1 text-sm focus:outline-none"
        />
        <datalist id={listId}>
          {options.map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
      </div>
    </div>
  )
}
