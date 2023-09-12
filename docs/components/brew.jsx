'use client'

// The illustrations of the landing page (content/index.mdx). They show sample
// runs: the commit hashes are made up; the Formula of octomation/maintainer
// v0.6.2 is tests/fixtures/tap/maintainer.rb, and the checks, decisions,
// messages, the commit and the record are the action's own
// (scripts/package.mjs, scripts/publish.mjs and scripts/hub-kit.mjs).
import { useState } from 'react'

/* ——— A command with a copy button ——— */

export function Command({ children, label, prompt = '$' }) {
  const [state, setState] = useState('')
  const copy = async () => {
    try { await navigator.clipboard.writeText(children); setState('Copied') }
    catch { setState('Select and copy') }
    setTimeout(() => setState(''), 2000)
  }
  return (
    <div className="ba-command">
      <code tabIndex={0}>{prompt && <span aria-hidden="true">{prompt} </span>}{children}</code>
      <button type="button" onClick={copy}>{state || 'Copy'}<span className="demo-sr-only"> {label}</span></button>
      <span className="demo-sr-only" role="status">{state}</span>
    </div>
  )
}

/* ——— The hero: one release, from the tag to brew upgrade ——— */

// In the order the action checks them (scripts/publish.mjs).
const CHECKS = [
  ['PUB_MAINTAINER', 'the tap admits octomation/maintainer'],
  ['v0.6.2', 'a published release, not a prerelease'],
  ['class Maintainer', 'the Formula of the name maintainer'],
  ['version "0.6.2"', 'the release, nothing else'],
  ['4 downloads', 'each an asset of v0.6.2 with its own sha256'],
  ['.github/card.json', 'the record, its icon and preview'],
]

// Every element of the stage enters at its own beat (--d), in CSS: the page
// works without script, and reduced motion shows the finished run at once.
// Replay mounts the stage again, which restarts the animations.
export function ReleaseStage() {
  const [run, setRun] = useState(0)
  return (
    <figure className="ba-stage" aria-label="A sample release: GoReleaser writes the Formula, the brew job checks it and commits it to the tap with its record, and brew upgrades">
      <div className="ba-stage-grid" key={run}>
        <section className="ba-pane">
          <header><span className="ba-dots" aria-hidden="true"><i /><i /><i /></span><span>octomation/maintainer</span></header>
          <div className="ba-term">
            <p className="ba-beat" style={{ '--d': 0 }}><b>$</b> git push origin v0.6.2</p>
            <p className="ba-beat ba-term-out" style={{ '--d': 0.6 }}>* [new tag] v0.6.2 → v0.6.2</p>
          </div>
          <div className="ba-job is-done ba-beat" style={{ '--d': 1.2 }}>
            <span className="ba-job-dot" aria-hidden="true" />
            <span><b>cd</b> · Releasing</span>
            <small>goreleaser release; brews skip_upload: true leaves dist/homebrew/Formula/maintainer.rb</small>
          </div>
          <div className="ba-job ba-beat" style={{ '--d': 2 }}>
            <span className="ba-job-dot" aria-hidden="true" />
            <span><b>cd</b> · Publishing the Formula</span>
            <small>uses: octomation/brew-action@v0.1.0</small>
          </div>
        </section>

        <section className="ba-pane is-action">
          <header><span className="ba-glyph" aria-hidden="true">🍻</span><span>brew-action</span></header>
          <ol className="ba-checks">
            {CHECKS.map(([key, text], i) => (
              <li key={key} className="ba-beat" style={{ '--d': 2.8 + i * 0.55 }}>
                <span className="ba-tick" aria-hidden="true">✓</span>
                <code>{key}</code><span>{text}</span>
              </li>
            ))}
          </ol>
          <p className="ba-decision ba-beat" style={{ '--d': 6.4 }}>decision: <b>publish</b></p>
        </section>

        <section className="ba-pane">
          <header><span className="ba-dots" aria-hidden="true"><i /><i /><i /></span><span>octolab/homebrew-tap · main</span></header>
          <div className="ba-commit ba-beat" style={{ '--d': 7.1 }}>
            <p><b>chore(maintainer): publish v0.6.2</b><span className="ba-verified">Verified</span></p>
            <small>octolab-releaser[bot] committed · 5e1d0a7</small>
          </div>
          <div className="ba-diff ba-beat" style={{ '--d': 7.7 }}>
            <p className="ba-diff-file">Formula/maintainer.rb · catalog/maintainer/</p>
            <p className="is-del">-  version "0.6.1"</p>
            <p className="is-add">+  version "0.6.2"</p>
            <p className="is-add">+  "tagline": "Your assistant for Open Source work."</p>
          </div>
          <p className="ba-tag ba-beat" style={{ '--d': 8.4 }}><span aria-hidden="true">⌁</span> maintainer--v0.6.2</p>
        </section>
      </div>

      <div className="ba-goget">
        <p className="ba-beat" key={`up-${run}`} style={{ '--d': 9.2 }}><b>$</b> brew upgrade octolab/tap/maintainer</p>
        <p className="ba-beat ba-term-out" key={`done-${run}`} style={{ '--d': 9.8 }}>==&gt; Upgrading octolab/tap/maintainer 0.6.1 -&gt; 0.6.2</p>
        <button type="button" className="ba-replay" onClick={() => setRun(run + 1)}>Run it again <span aria-hidden="true">↻</span></button>
      </div>
      <figcaption>A sample run of octomation/maintainer v0.6.2: the commit hash and the tagline are made up; the checks, the commit and the tag are what the action does.</figcaption>
    </figure>
  )
}

/* ——— The job, shortened ——— */

const k = (s) => <span className="k">{s}</span>
const s = (x) => <span className="s">{x}</span>
const c = (x) => <span className="c">{x}</span>

export function JobFigure() {
  return (
    <figure className="ba-tile" aria-label="The brew job of a release workflow, shortened">
      <pre className="ba-yaml" tabIndex={0}>
        {k('brew')}:{'\n'}
        {'  '}{k('name')}: Publishing the Formula{'\n'}
        {'  '}{k('needs')}: [ release ]{'\n'}
        {'  '}{k('if')}: {s("!contains(github.ref_name, '-')")}{'\n'}
        {'  '}{k('steps')}:{'\n'}
        {'    '}- {k('id')}: tap {c('# the Releaser App, for octolab/homebrew-tap')}{'\n'}
        {'      '}{k('uses')}: {s('actions/create-github-app-token@v3.4.0')}{'\n'}
        {'    '}- {c('# the Formula GoReleaser left in the release job')}{'\n'}
        {'      '}{k('uses')}: {s('actions/download-artifact@v8.0.2')}{'\n'}
        {'      '}{k('with')}: {'{'} {k('name')}: homebrew, {k('path')}: dist/homebrew {'}'}{'\n'}
        <span className="hl">{'    '}- {k('uses')}: {s('octomation/brew-action@v0.1.0')}</span>{'\n'}
        <span className="hl">{'      '}{k('with')}:</span>{'\n'}
        <span className="hl">{'        '}{k('token')}: {'${{ steps.tap.outputs.token }}'}</span>{'\n'}
        <span className="hl">{'        '}{k('formula')}: dist/homebrew/Formula/maintainer.rb</span>
      </pre>
    </figure>
  )
}

/* ——— The gate: who may publish is decided in GitHub ——— */

export function GateFigure() {
  return (
    <div className="ba-decide">
      <div className="ba-decide-run">
        <p className="ba-decide-state">octolab › Settings › Variables › <b>PUB_HARNESS</b> = harness=lifeosm/harness, not opened to octolab/homebrew-tap.</p>
        <div className="ba-annotation is-fail">
          <b>✕ Publishing the Formula</b>
          <code>::error::octolab/homebrew-tap does not admit harness=lifeosm/harness. The owner of octolab admits it: create the variable PUB_HARNESS = "harness=lifeosm/harness" with access for selected repositories, if it does not exist (gh api -X POST orgs/octolab/actions/variables …), then open it to the hub (gh api -X PUT orgs/octolab/actions/variables/PUB_HARNESS/repositories/…); …Then run the failed job again.</code>
        </div>
        <div className="ba-annotation is-log"><code>$ gh run rerun 1234567890 --failed</code></div>
        <p className="ba-decide-result">Nothing was read from the project and nothing was written to the tap. The owner opens the variable once; the rerun publishes, and GoReleaser does not run again.</p>
      </div>
    </div>
  )
}

/* ——— The decision: what the tap holds decides what a run does ——— */

const CASES = [
  {
    id: 'new', label: 'No Formula yet', state: 'The tap has no Formula/maintainer.rb.',
    decision: 'publish', changed: true, tone: 'ok',
    result: 'One commit with the Formula and catalog/maintainer/, chore(maintainer): publish v0.6.2, then the tag maintainer--v0.6.2 on it.',
  },
  {
    id: 'older', label: 'An older release', state: 'Formula/maintainer.rb says version "0.6.1".',
    decision: 'publish', changed: true, tone: 'ok',
    result: 'Writes v0.6.2 over it, with the record of v0.6.2; brew upgrade takes it from there.',
  },
  {
    id: 'goreleaser', label: 'GoReleaser pushed it', state: 'Formula/maintainer.rb is the same v0.6.2, pushed by GoReleaser before the project moved to brew-action.',
    decision: 'publish', changed: true, tone: 'ok',
    result: 'Writes only what is missing, catalog/maintainer/, in a publication commit, and tags that commit, not GoReleaser’s push. The Formula stays as it is.',
  },
  {
    id: 'same', label: 'The same files', state: 'The Formula and the record are exactly what this run writes; the tag is there.',
    decision: 'unchanged', changed: false, tone: 'ok',
    log: 'octolab/homebrew-tap already holds this Formula and its record',
    result: 'Nothing to write. Rerunning a finished job is safe, and a lost tag is put back on the publication that wrote these files: a tag never names a commit the action did not write.',
  },
  {
    id: 'newer-action', label: 'A newer action', state: 'The record of v0.6.2 was written by brew-action v0.2.0; this run pins v0.1.0.',
    decision: 'unchanged', changed: false, tone: 'note',
    log: '::notice::catalog/maintainer/index.json of v0.6.2 was written by octomation/brew-action@v0.2.0, newer than octomation/brew-action@v0.1.0; nothing to do',
    result: 'A notice and a green run: a rerun with an older pin never takes the newer record back.',
  },
  {
    id: 'newer', label: 'A newer release', state: 'Formula/maintainer.rb says version "0.7.0".',
    decision: 'failure', tone: 'fail',
    log: '::error::octolab/homebrew-tap holds maintainer 0.7.0, newer than v0.6.2; refusing to downgrade it',
    result: 'The job fails: brew would downgrade every machine. A patch of an older line stays a GitHub release.',
  },
  {
    id: 'other', label: 'Another repository', state: 'Formula/maintainer.rb downloads from the releases of acme/maintainer.',
    decision: 'failure', tone: 'fail',
    log: '::error::octolab/homebrew-tap: Formula/maintainer.rb installs from acme/maintainer, not from the releases of octomation/maintainer; set the name input, or a maintainer moves it',
    result: 'The job fails: a name belongs to one repository.',
  },
  {
    id: 'pre', label: 'A prerelease', state: 'The tag is v0.7.0-rc.1.',
    decision: 'failure', tone: 'fail', tag: 'v0.7.0-rc.1',
    log: '::error::v0.7.0-rc.1 is a prerelease: the tap takes stable releases only; run the brew job on vX.Y.Z tags only',
    result: 'The job fails before anything is read: the brew job runs on stable tags only.',
  },
]

export function DecisionDemo() {
  const [id, setId] = useState('new')
  const x = CASES.find(y => y.id === id)
  return (
    <div className="ba-decide">
      <div className="ba-decide-cases" role="group" aria-label="What the tap holds">
        {CASES.map(y => (
          <button key={y.id} type="button" aria-pressed={y.id === id} onClick={() => setId(y.id)} className={`is-${y.tone}`}>
            <i aria-hidden="true" />{y.label}
          </button>
        ))}
      </div>
      <div className="ba-decide-run" aria-live="polite">
        <p className="ba-decide-state">{x.state}</p>
        {x.decision === 'failure' ? (
          <div className="ba-annotation is-fail"><b>✕ Publishing the Formula</b><code>{x.log}</code></div>
        ) : (
          <>
            {x.log && <div className={`ba-annotation is-${x.log.startsWith('::notice') ? 'note' : 'log'}`}><code>{x.log}</code></div>}
            <div className="ba-summary">
              <p className="ba-summary-head">octolab/homebrew-tap</p>
              <div className="ba-summary-table" role="table" aria-label="Step summary">
                <div role="row"><span role="columnheader">Package</span><span role="columnheader">Release</span><span role="columnheader">Decision</span><span role="columnheader">Tag</span></div>
                <div role="row"><span role="cell"><code>Formula/maintainer.rb</code></span><span role="cell">{x.tag || 'v0.6.2'}</span><span role="cell"><b className={`ba-chip is-${x.tone}`}>{x.decision}</b></span><span role="cell">maintainer--v0.6.2</span></div>
              </div>
              <p className="ba-outputs"><code>decision={x.decision}</code> <code>changed={String(x.changed)}</code></p>
            </div>
          </>
        )}
        <p className="ba-decide-result">{x.result}</p>
      </div>
    </div>
  )
}

/* ——— The record: what a person reads about the package ——— */

export function RecordFigure() {
  return (
    <figure className="ba-tile" aria-label="The catalog record a publication writes, shortened">
      <pre className="ba-yaml" tabIndex={0}>
        {c('// catalog/reminders/index.json, from .github/card.json at v0.1.1')}{'\n'}
        {'{'}{'\n'}
        {'  '}{k('"name"')}: {s('"reminders"')},{'\n'}
        {'  '}{k('"repository"')}: {s('"tact-app/reminders"')},{'\n'}
        {'  '}{k('"title"')}: {s('"Tact Reminders"')},{'\n'}
        {'  '}{k('"tagline"')}: {s('"See every deadline coming."')},{'\n'}
        {'  '}{k('"kind"')}: {s('"service"')}, {k('"status"')}: {s('"active"')},{'\n'}
        {'  '}{k('"icon"')}: {s('"icon.svg"')}, {k('"og"')}: {s('"og.png"')},{'\n'}
        <span className="hl">{'  '}{k('"hub"')}: {'{'} {k('"local"')}: {s('"http://reminders.localhost:17843/"')}, {k('"open"')}: true {'}'},</span>{'\n'}
        {'  '}{k('"publisher"')}: {s('"octomation/brew-action@v0.1.0"')}{'\n'}
        {'}'}
      </pre>
    </figure>
  )
}
