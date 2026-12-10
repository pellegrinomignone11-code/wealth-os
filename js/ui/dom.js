export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue
    if (key === 'class') node.className = value
    else if (key === 'text') {
      node.textContent = String(value)
      if (/\d[\d.,]*\s*(€|%)/.test(node.textContent)) node.setAttribute('data-sensitive', '')
    }
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value)
    else node.setAttribute(key, value === true ? '' : String(value))
  }
  for (const child of [].concat(children)) {
    if (child == null || child === false) continue
    node.append(child.nodeType ? child : document.createTextNode(String(child)))
  }
  return node
}

export const SVG = 'http://www.w3.org/2000/svg'

export function svg(name, attrs = {}, children = []) {
  const node = document.createElementNS(SVG, name)
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value))
  for (const child of [].concat(children)) if (child) node.append(child)
  return node
}
