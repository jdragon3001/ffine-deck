// The light strip along the bottom of the D6. The fifine app has no command that reaches it (its setRGB sends
// another model's), so the colour goes to the deck over USB, by a script that every Mac can run.
// The D6 takes colours only in one of its own lighting modes, reached with the light button on the deck,
// and never says which mode it is in; so the colour is sent again now and then, also for a deck plugged back in.
import { execFile } from 'node:child_process';

const RESEND_MS = 30e3;
const STATUS = { blocked: '#ff0000', done: '#00ff00' }; // the first one that some session is in wins
const OSASCRIPT = process.env.DECK_LIGHT ?? '/usr/bin/osascript'; // tests swap in a stub

// The command: "CRTAd", the number of lights, then red, green and blue for each, filled up to one report.
const LIGHTS = 18;
const command = color => Buffer.concat([Buffer.from('CRTAd'), Buffer.from([LIGHTS]), Buffer.from(color.slice(1).repeat(LIGHTS), 'hex')]);
const SCRIPT = `ObjC.import('Foundation'); ObjC.import('IOKit')
const fns = { IOHIDManagerCreate: ['id', ['void *', 'unsigned int']], IOHIDManagerSetDeviceMatching: ['void', ['id', 'id']],
  IOHIDManagerCopyDevices: ['id', ['id']], IOHIDDeviceGetProperty: ['id', ['id', 'id']], IOHIDDeviceOpen: ['int', ['id', 'unsigned int']],
  IOHIDDeviceSetReport: ['int', ['id', 'unsigned int', 'long', 'void *', 'long']] }
for (const f in fns) ObjC.bindFunction(f, fns[f])
function run([command]) {
  const manager = $.IOHIDManagerCreate(null, 0)
  $.IOHIDManagerSetDeviceMatching(manager, $({ VendorID: 0x3142, PrimaryUsagePage: 0xFFA0 }))
  const decks = $.IOHIDManagerCopyDevices(manager)
  if (decks.isNil()) return
  const bytes = $.NSData.alloc.initWithBase64EncodedStringOptions($(command), 0)
  for (const deck of ObjC.unwrap(decks.allObjects)) {
    const size = $.IOHIDDeviceGetProperty(deck, $('MaxOutputReportSize')).intValue
    if (size < bytes.length || $.IOHIDDeviceOpen(deck, 0) !== 0) continue
    const report = $.NSMutableData.dataWithLength(size)
    report.replaceBytesInRangeWithBytes($.NSMakeRange(0, bytes.length), bytes.bytes)
    $.IOHIDDeviceSetReport(deck, 1, 0, report.bytes, size)
  }
}`;

// `light` is the person's setting (see store.mjs), `states` what the sessions on the deck show. Null: leave it alone.
export function lightColor(light, states) {
  if (!light) return null;
  const status = light.status && Object.keys(STATUS).find(s => states.includes(s));
  if (!status && light.mode === 'off') return '#000000';
  const color = status ? STATUS[status] : light.color ?? '#ffffff';
  const dim = i => Math.round(parseInt(color.slice(i, i + 2), 16) * (light.brightness ?? 100) / 100).toString(16).padStart(2, '0');
  return `#${dim(1)}${dim(3)}${dim(5)}`;
}

// `current()` gives the colour to show now.
export function startLight(current) {
  let last = null, sentAt = 0;
  setInterval(() => {
    const color = current();
    if (!color || (color === last && Date.now() - sentAt < RESEND_MS)) { last = color; return; }
    last = color; sentAt = Date.now();
    execFile(OSASCRIPT, ['-l', 'JavaScript', '-e', SCRIPT, command(color).toString('base64'), color], { timeout: 5000 }, () => {});
  }, 500).unref();
}
