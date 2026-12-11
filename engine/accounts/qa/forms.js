export const byId = id => document.getElementById(id)
export function make(tag, label, cls) {
  const node = document.createElement(tag)
  if (label !== undefined) node.textContent = label
  if (cls) node.className = cls
  return node
}

export function button(text, call, primary = false) {
  const el = make('button', text, primary ? 'primary' : undefined)
  el.type = 'button'
  el.addEventListener('click', call)
  return el
}

export function group(...nodes) {
  const el = make('div', undefined, 'actions')
  el.append(...nodes)
  return el
}

export function field(form, name, title, { type = 'text', value, options, required = false, ...attributes } = {}) {
  const label = make('label', title, type === 'checkbox' ? 'checkbox' : undefined)
  const input = make(options ? 'select' : 'input')
  input.name = name
  if (options) for (const [key, text] of options) {
    const option = make('option', text)
    option.value = key
    input.append(option)
  }
  else input.type = type
  input.required = required
  if (value !== undefined) input.value = value
  for (const [key, val] of Object.entries(attributes)) input.setAttribute(key, val)
  label.append(input)
  form.append(label)
  return input
}

export function cents(value) {
  const match = /^(-?)([0-9]{1,13})(?:[,.]([0-9]{1,2}))?$/.exec(String(value ?? '').trim())
  if (!match) throw new Error('Inserisci un importo con al massimo due decimali.')
  return (BigInt(match[1] + match[2]) * 100n + BigInt(match[1] + (match[3] ?? '').padEnd(2, '0'))).toString()
}

export const euro = value => {
  if (value == null) return 'Non disponibile'
  const number = BigInt(value)
  const abs = number < 0n ? -number : number
  return (number < 0n ? '−' : '') + '€ ' + (abs / 100n).toLocaleString('it-IT') + ',' + (abs % 100n).toString().padStart(2, '0')
}
export const today = () => {
  const formatter = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' })
  return formatter.format(new Date())
}
