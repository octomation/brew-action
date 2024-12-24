// The configuration of the showcase, hugs.json at the root of the tap
// (#Showcase of the contract): publish reads it through the API before it
// writes anything and refuses a repository that is not a tap of a contract
// this action writes. It reads nothing else of it: the site is Hugs's.

import { RefusedError } from './package.mjs'
import { TYPE } from './record.mjs'
import { CONTRACT } from './schema.mjs'
import { tapFile } from './tap.mjs'

export const CONFIG = 'hugs.json'

const refuse = (message) => {
  throw new RefusedError(message)
}

// acceptsOf judges a hugs.json: null when the showcase takes the records of
// this action, else why not. text is its content, null for no file.
export function acceptsOf(text, { catalog }) {
  if (text === null || text === undefined) return `${catalog} has no ${CONFIG}: it is not a showcase of Hugs; its owner adds the configuration of a tap, {"schema": ${CONTRACT}, "type": "${TYPE}", "site": "https://<host>"}`
  let config
  try {
    config = JSON.parse(text)
  } catch {
    return `${catalog}: ${CONFIG} is not JSON; its owner fixes it`
  }
  if (config === null || typeof config !== 'object' || Array.isArray(config)) return `${catalog}: ${CONFIG} is not a JSON object; its owner fixes it`
  if (config.type !== TYPE) return `${catalog} is a showcase of type ${JSON.stringify(config.type ?? null)}, not ${TYPE}: brew-action publishes into a tap; name the tap in catalog-repository`
  if (!Number.isInteger(config.schema)) return `${catalog}: ${CONFIG} names no contract number (schema); its owner fixes it`
  if (config.schema < CONTRACT) return `${catalog} accepts contract ${config.schema}, and this action writes contract ${CONTRACT}: the tap moves to a version of Hugs that accepts ${CONTRACT} first`
  return null
}

// checkShowcase reads hugs.json of the tap at a commit (the head of main
// by default) and refuses a tap that does not take the records of this
// action. Returns the configuration.
export async function checkShowcase(rest, catalog, ref) {
  const bytes = await tapFile(rest, catalog, CONFIG, ref)
  const text = bytes === null ? null : bytes.toString('utf8')
  const why = acceptsOf(text, { catalog })
  if (why) refuse(why)
  return JSON.parse(text)
}
