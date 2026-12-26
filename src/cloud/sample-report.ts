import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * What the tools report for the sample board, in plain words.
 *
 * Each entry names a planted fault of the recording. Tests check that the list
 * is complete and that the named tool really finds the fault.
 */
export const SAMPLE_FINDINGS = [
  {
    id: 'usb-cc2-open',
    tool: 'easyeda_erc_run',
    where: 'J1, pin B5',
    title: 'USB-C pin CC2 is not connected',
    effect: 'Some USB-C chargers and laptops will not power the board.',
  },
  {
    id: 'esp32-en-floating',
    tool: 'easyeda_semantic_erc_auto',
    where: 'U2, pin EN',
    title: 'The ESP32 enable pin has no pull-up',
    effect: 'The module may not start, or may reset at random.',
  },
  {
    id: 'i2c-sda-no-pullup',
    tool: 'easyeda_semantic_erc_auto',
    where: 'I2C_SDA',
    title: 'One I2C line has no pull-up resistor',
    effect: 'The sensor may not answer. The clock line has its resistor; the data line does not.',
  },
  {
    id: 'uart-clearance',
    tool: 'easyeda_drc_run',
    where: 'UART_TX and UART_RX',
    title: 'Two traces are too close',
    effect: 'The gap is 2.9 mil and the board rule asks for 4 mil, so they could short.',
  },
  {
    id: 'vbus-narrow-trace',
    tool: 'easyeda_pcb_route_geometry_review',
    where: 'VBUS, near the USB connector',
    title: 'The supply trace narrows to 6 mil',
    effect: 'The rest is 17 mil or wider. The design rules allow it; the review limit was 0.25 mm.',
  },
  {
    id: 'r7-no-part-number',
    tool: 'easyeda_bom_validate',
    where: 'R7',
    title: 'A resistor has no part number',
    effect: 'An assembly order would be missing this part.',
  },
] as const;

const HERE = dirname(fileURLToPath(import.meta.url));
const preview = readFileSync(join(HERE, 'sample-board', 'images', 'preview.webp'));

/** The picture is inlined, so the public ingress needs no additional path. */
export const SAMPLE_REPORT_HTML = `<section class="sample-report" aria-labelledby="sample-report-title">
<p class="section-kicker">SAMPLE REPORT</p><h2 id="sample-report-title">What it finds on a faulty board</h2>
<p class="sample-report-intro">We drew this small ESP32 sensor board in EasyEDA Pro and planted six faults in it. The checks report all six. You can repeat this in your own AI app: sign in and choose the sample board. No editor is needed.</p>
<div class="sample-report-grid"><img src="data:image/webp;base64,${preview.toString('base64')}" width="862" height="506" alt="Top view of the sample board with a USB-C connector on the left and an ESP32 module on the right">
<ol>${SAMPLE_FINDINGS.map(
  ({ title, where, effect, tool }) =>
    `<li><strong>${title}</strong><span class="sample-report-where">${where}</span><p>${effect}</p><code>${tool}</code></li>`,
).join('')}</ol></div>
<p class="sample-report-note">Automated checks do not replace an engineering review, and a clean result is not proof that a board works.</p>
</section>`;
