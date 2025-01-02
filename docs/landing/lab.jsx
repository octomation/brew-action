'use client'

// Interactive engineering workbench for brew-action:
// 1. 7-state tap decision simulator (GoReleaser takeover & backport guard)
// 2. Formula vs Cask line-to-field mapper (shows exact Ruby line -> #BrewRecord field)
// 3. Interactive archive SHA-256 tamper gate
import { useState } from 'react'
import { useStage } from '../kit/stage.jsx'
import { onTabKeyDown } from '../kit/tabs.jsx'

const TAB_IDS = ['states', 'xray', 'sha']

const CASES = [
  {
    id: 'new',
    label: 'Fresh Formula',
    tone: 'ok',
    decision: 'publish',
    changed: 'true',
    tag: 'rocket--v1.2.0',
    state: 'The tap has no Formula/rocket.rb yet.',
    log: 'chore(rocket): publish v1.2.0 · Verified by GitHub',
    result: 'Commits Formula/rocket.rb, catalog/rocket/index.json, thumb.png, icon.svg and history/rocket/v1.2.0.json, then tags rocket--v1.2.0.',
  },
  {
    id: 'older',
    label: 'Upgrade 1.1.0 → 1.2.0',
    tone: 'ok',
    decision: 'publish',
    changed: 'true',
    tag: 'rocket--v1.2.0',
    state: 'Formula/rocket.rb on main is version "1.1.0".',
    log: 'chore(rocket): publish v1.2.0 · 4 sha256 assets matched',
    result: 'Upgrades Formula/rocket.rb and catalog/rocket/index.json to v1.2.0; brew upgrade picks it up immediately.',
  },
  {
    id: 'goreleaser',
    label: 'GoReleaser pushed first',
    tone: 'ok',
    decision: 'publish',
    changed: 'true',
    tag: 'rocket--v1.2.0',
    state: 'Formula/rocket.rb is already v1.2.0 from an older direct GoReleaser push, without a Hugs card.',
    log: 'chore(rocket): publish v1.2.0 · adds catalog/rocket/ and tags publication commit',
    result: 'Keeps the Formula untouched, writes the missing Hugs catalog record and tags the verified publication commit.',
  },
  {
    id: 'same',
    label: 'Idempotent rerun',
    tone: 'ok',
    decision: 'unchanged',
    changed: 'false',
    tag: 'rocket--v1.2.0',
    state: 'Formula/rocket.rb, catalog/rocket/ and tag rocket--v1.2.0 already match this run.',
    log: 'octolab/homebrew-tap already holds this Formula and its record',
    result: 'Writes nothing and exits green. Rerunning a failed sibling job never duplicates tap commits.',
  },
  {
    id: 'newer',
    label: 'Backport older tag',
    tone: 'note',
    decision: 'history',
    changed: 'true',
    tag: '—',
    state: 'Formula/rocket.rb on main already serves v1.3.0; this run is patch v1.2.1.',
    log: 'octolab/homebrew-tap holds a newer rocket than v1.2.1: writing history/rocket/v1.2.1.json only',
    result: 'Records v1.2.1 in history/ without downgrading Formula/rocket.rb on main.',
  },
  {
    id: 'other',
    label: 'Name owned elsewhere',
    tone: 'fail',
    decision: 'failure',
    changed: 'false',
    tag: '—',
    state: 'Formula/rocket.rb in the tap downloads from other/rocket instead of acme/rocket.',
    log: '::error::octolab/homebrew-tap: Formula/rocket.rb installs from other/rocket; set the name input, or a maintainer moves it',
    result: 'Refuses to overwrite another repository’s package.',
  },
  {
    id: 'pre',
    label: 'Prerelease -rc.1',
    tone: 'note',
    decision: 'skip',
    changed: 'false',
    tag: '—',
    state: 'The release tag is v1.3.0-rc.1.',
    log: '::notice::v1.3.0-rc.1 is a prerelease: the tap publishes stable releases only',
    result: 'Green skip before reading the tap or downloading artifacts.',
  },
]

const MAPPINGS = {
  formula: {
    label: 'Formula/rocket.rb (CLI + Service)',
    rows: [
      ['class Rocket < Formula', 'package: "formula", project.name: "rocket"'],
      ['version "1.2.0" · license "MIT"', 'tag: "v1.2.0", project.license: "MIT"'],
      ['on_macos / on_arm → url "...darwin_arm64.tar.gz"', 'platforms: ["darwin/amd64", "darwin/arm64", "linux/amd64", "linux/arm64"]'],
      ['bin.install "rocket"', 'binaries: ["rocket"], apps: []'],
      ['caveats → http://rocket.localhost:18080/', 'service: { "url": "http://rocket.localhost:18080/", "open": null }'],
      ['system "#{bin}/rocket", "version"', 'version_command: "rocket version"'],
    ],
  },
  cask: {
    label: 'Casks/sushi.rb (macOS App)',
    rows: [
      ['cask "sushi" do', 'package: "cask", project.name: "sushi"'],
      ['url ".../Sushi_0.3.1_universal.dmg"', 'platforms: ["darwin/all"], service: null'],
      ['depends_on macos: ">= :sonoma"', 'macos: "sonoma"'],
      ['app "Sushi.app"', 'apps: ["Sushi.app"]'],
      ['binary "#{appdir}/Sushi.app/Contents/MacOS/sushi"', 'binaries: ["sushi"], version_command: null'],
    ],
  },
}

const RELEASE_SUM = '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08'

export function Lab() {
  const stage = useStage()
  const [tab, setTab] = useState('states')
  const [caseId, setCaseId] = useState('new')
  const [kind, setKind] = useState('formula')
  const [lineIdx, setLineIdx] = useState(0)
  const [bottleSha, setBottleSha] = useState(RELEASE_SUM)

  const current = CASES.find(c => c.id === caseId)
  const mapping = MAPPINGS[kind]
  const activeRow = mapping.rows[Math.min(lineIdx, mapping.rows.length - 1)]
  const trimmedSha = bottleSha.trim()
  const shaValid = /^[0-9a-fA-F]{64}$/.test(trimmedSha)
  const shaMatches = shaValid && trimmedSha.toLowerCase() === RELEASE_SUM

  const pickCase = item => {
    setCaseId(item.id)
    stage?.pulse(item.tone === 'ok' ? 0.85 : 0.4)
  }

  return (
    <div className="lab-card">
      <div
        className="lab-modes"
        role="tablist"
        aria-label="brew-action engineering workbench"
        onKeyDown={e =>
          onTabKeyDown(
            e,
            TAB_IDS,
            tab,
            next => {
              setTab(next)
              if (next === 'xray') setLineIdx(0)
            },
            'brew-lab',
          )
        }
      >
        <button
          id="brew-lab-tab-states"
          type="button"
          role="tab"
          tabIndex={tab === 'states' ? 0 : -1}
          aria-selected={tab === 'states'}
          aria-controls="brew-lab-panel-states"
          onClick={() => setTab('states')}
        >
          Tap States (7)
        </button>
        <button
          id="brew-lab-tab-xray"
          type="button"
          role="tab"
          tabIndex={tab === 'xray' ? 0 : -1}
          aria-selected={tab === 'xray'}
          aria-controls="brew-lab-panel-xray"
          onClick={() => {
            setTab('xray')
            setLineIdx(0)
          }}
        >
          Formula &amp; Cask Mapper
        </button>
        <button
          id="brew-lab-tab-sha"
          type="button"
          role="tab"
          tabIndex={tab === 'sha' ? 0 : -1}
          aria-selected={tab === 'sha'}
          aria-controls="brew-lab-panel-sha"
          onClick={() => setTab('sha')}
        >
          Archive SHA-256 Gate
        </button>
      </div>

      <div
        id="brew-lab-panel-states"
        className="lab-pane"
        role="tabpanel"
        aria-labelledby="brew-lab-tab-states"
        hidden={tab !== 'states'}
      >
          <div className="lab-pills" role="group" aria-label="Tap state">
            {CASES.map(item => (
              <button
                key={item.id}
                type="button"
                className="lab-pill"
                data-tone={item.tone}
                aria-pressed={item.id === caseId}
                onClick={() => pickCase(item)}
              >
                <i aria-hidden="true" />
                {item.label}
              </button>
            ))}
          </div>

          <p className="lab-state">{current.state}</p>
          <div className="lab-log" data-tone={current.tone}>
            <code>{current.log}</code>
          </div>

          <div className="lab-summary">
            <div>
              <span>Package</span>
              <b>Formula/rocket.rb</b>
            </div>
            <div>
              <span>Decision</span>
              <b data-tone={current.tone}>{current.decision}</b>
            </div>
            <div>
              <span>Changed</span>
              <b>{current.changed}</b>
            </div>
            <div>
              <span>Tap tag</span>
              <b>{current.tag}</b>
            </div>
          </div>
          <p className="lab-result">{current.result}</p>
      </div>

      <div
        id="brew-lab-panel-xray"
        className="lab-pane"
        role="tabpanel"
        aria-labelledby="brew-lab-tab-xray"
        hidden={tab !== 'xray'}
      >
          <div className="lab-pills" role="group" aria-label="Package kind">
            {Object.entries(MAPPINGS).map(([id, item]) => (
              <button
                key={id}
                type="button"
                className="lab-pill"
                data-tone="ok"
                aria-pressed={id === kind}
                onClick={() => {
                  setKind(id)
                  setLineIdx(0)
                }}
              >
                <i aria-hidden="true" />
                {item.label}
              </button>
            ))}
          </div>

          <p className="lab-state">Select any Ruby declaration line to see the exact <code>#BrewRecord</code> field extracted without running Ruby:</p>
          <div className="lab-lines" role="group" aria-label="Ruby source lines">
            {mapping.rows.map(([ruby, field], idx) => (
              <button
                key={ruby}
                type="button"
                aria-pressed={idx === lineIdx}
                onClick={() => setLineIdx(idx)}
                onPointerEnter={() => setLineIdx(idx)}
              >
                <code>{ruby}</code>
                <em>→ #BrewRecord</em>
              </button>
            ))}
          </div>
          <div className="lab-log" data-tone="ok">
            <code>{activeRow[1]}</code>
          </div>
      </div>

      <div
        id="brew-lab-panel-sha"
        className="lab-pane"
        role="tabpanel"
        aria-labelledby="brew-lab-tab-sha"
        hidden={tab !== 'sha'}
      >
          <div className="lab-pills">
            <button type="button" className="lab-pill" data-tone="ok" aria-pressed={shaMatches} onClick={() => setBottleSha(RELEASE_SUM)}>
              <i aria-hidden="true" />
              Valid release sha256
            </button>
            <button
              type="button"
              className="lab-pill"
              data-tone="fail"
              aria-pressed={!shaMatches}
              onClick={() => setBottleSha('000000000000000000000000000000000000000000000000000000000000dead')}
            >
              <i aria-hidden="true" />
              Simulate tampered archive digest
            </button>
          </div>

          <label className="lab-input">
            <span>Formula sha256 for rocket_1.2.0_darwin_arm64.tar.gz (case-insensitive 64-hex; normalized to lowercase)</span>
            <input value={bottleSha} onChange={e => setBottleSha(e.target.value)} spellCheck="false" autoComplete="off" />
          </label>

          <div className="lab-log" data-tone={shaMatches ? 'ok' : 'fail'}>
            <code>
              {!shaValid
                ? `✕ ::error::Formula/rocket.rb: the sha256 "${trimmedSha}" is not 64 hex digits`
                : shaMatches
                  ? `✓ check --release passed: archive URL exists on release v1.2.0 and normalized sha256 matches checksums.txt (${RELEASE_SUM.slice(0, 16)}…)`
                  : `✕ ::error::Formula/rocket.rb: sha256 ${trimmedSha.toLowerCase().slice(0, 16)}… is not the checksum of rocket_1.2.0_darwin_arm64.tar.gz in release v1.2.0 (${RELEASE_SUM.slice(0, 16)}…)`}
            </code>
          </div>
      </div>
    </div>
  )
}
