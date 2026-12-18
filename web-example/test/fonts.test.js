import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { WebMscore } from './helpers.js'

/**
 * A one-staff score, one measure per entry of `measures` (the elements placed before its
 * whole note), the `lyrics` are sung on these notes
 */
function scoreWith({ measures = [], lyrics = [] }) {
    const n = Math.max(measures.length, lyrics.length)
    let body = ''
    for (let i = 0; i < n; i++) {
        const ts = i === 0 ? '<TimeSig><sigN>4</sigN><sigD>4</sigD></TimeSig>' : ''
        const lyric = lyrics[i] ? `<Lyrics><text>${lyrics[i]}</text></Lyrics>` : ''
        body += `<Measure><voice>${ts}${measures[i] || ''}<Chord><durationType>whole</durationType>${lyric}`
            + '<Note><pitch>72</pitch><tpc>14</tpc></Note></Chord></voice></Measure>'
    }
    return `<?xml version="1.0" encoding="UTF-8"?>
<museScore version="3.02"><Score><Division>480</Division>
<Part><Staff id="1"><StaffType group="pitched"><name>stdNormal</name></StaffType></Staff><trackName>Piano</trackName>
<Instrument><longName>Piano</longName><trackName>Piano</trackName><Channel><program value="0"/></Channel></Instrument></Part>
<Staff id="1">${body}</Staff></Score></museScore>`
}

const staffText = (text) => `<StaffText><text>${text}</text></StaffText>`

/**
 * The outlines of the elements of an SVG class, translated so that each path starts at 0,0:
 * the same glyphs give the same commands and (nearly) the same numbers wherever they are drawn
 */
async function outlines(xml, cls) {
    await WebMscore.ready
    const score = await WebMscore.load('mscx', Buffer.from(xml, 'utf8'), [], true)
    const svg = await score.saveSvg(0, false)
    score.destroy()
    return [...svg.matchAll(new RegExp(`<path class="${cls}"[^>]* d="([^"]*)"`, 'g'))].map(([, d]) => {
        const nums = d.match(/-?\d+(?:\.\d+)?/g).map(Number)
        const [x0, y0] = nums
        return {
            commands: d.replace(/[^A-Za-z]/g, ''),
            coords: nums.map((v, i) => v - (i % 2 ? y0 : x0)),
        }
    })
}

/** Both elements of the class are drawn with the same glyphs */
async function assertSameGlyphs(xml, cls) {
    const paths = await outlines(xml, cls)
    assert.equal(paths.length, 2, `two ${cls} paths`)
    const [a, b] = paths
    assert.equal(a.commands, b.commands, 'same path commands')
    // the coordinates are rounded to 2 decimals before the translation
    const maxDelta = Math.max(...a.coords.map((v, i) => Math.abs(v - b.coords[i])))
    assert.ok(maxDelta < 0.1, `same outlines (max delta ${maxDelta})`)
}

// Without fontconfig, Qt falls back on the loaded fonts in alphabetical order, so letters missing
// from the requested font came from Campania, whose contextual alternates draw "o" as "°" and "h"
// as "♮". The fallback is now Edwin, the default text font, after Bravura and Bravura Text.
describe('font fallback', () => {
    it('letters missing from the requested font are drawn with Edwin (lyrics in Bravura Text)', async () => {
        await assertSameGlyphs(scoreWith({ lyrics: ['Senhor', '<font face="Bravura Text"/>Senhor'] }), 'Lyrics')
    })

    it('text in a font that is not loaded is drawn with Edwin', async () => {
        await assertSameGlyphs(scoreWith({
            measures: [staffText('Senhor'), staffText('<font face="ITC Souvenir"/>Senhor')],
        }), 'StaffText')
    })

    // Edwin has Unicode accidentals too, it must not take precedence over Bravura for them
    for (const [font, text] of [['MScore Text', '♭♮♯𝄪𝄫'], ['ITC Souvenir', '♭♮♯𝄪𝄫'], ['FreeSans', '𝄪𝄫']]) {
        it(`music symbols missing from ${font} still come from Bravura`, async () => {
            await assertSameGlyphs(scoreWith({
                measures: [staffText(`<font face="Bravura"/>${text}`), staffText(`<font face="${font}"/>${text}`)],
            }), 'StaffText')
        })
    }
})
