import { PDFDocument, rgb } from 'pdf-lib'
import { Document, Paragraph, TextRun, Packer } from 'docx'
import { writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'

// Mono, 48 kHz PCM at -40 dBFS. Use only in a muted browser.
function signal(seconds, frequency) {
  const count = 48000 * seconds
  const out = Buffer.alloc(44 + count * 2)
  out.write('RIFF')
  out.write('WAVEfmt ', 8)
  out.write('data', 36)
  for (const [i, v] of [
    [4, out.length - 8],
    [16, 16],
    [24, 48000],
    [28, 96000],
    [40, out.length - 44],
  ])
    out.writeUInt32LE(v, i)
  for (const [i, v] of [
    [20, 1],
    [22, 1],
    [32, 2],
    [34, 16],
  ])
    out.writeUInt16LE(v, i)
  for (let i = 0; i < count; i++)
    out.writeInt16LE(Math.round(327 * Math.cos((2 * Math.PI * frequency * i) / 48000)), 44 + 2 * i)
  return out
}

export async function fixtures(dir) {
  await mkdir(dir, { recursive: true })
  const pdf = await PDFDocument.create()
  for (let i = 0; i < 2; i++) {
    const page = pdf.addPage([390, 14400])
    for (const y of [80, 7200, 14320]) {
      page.drawRectangle({
        x: 30,
        y: 14400 - y - 10,
        width: 20,
        height: 20,
        color: rgb(i === 0 ? 0.8 : 0.2, 0.2, y === 80 ? 0.2 : y === 7200 ? 0.5 : 0.8),
      })
      page.drawText('Page ' + (i + 1) + ' / ' + y, { x: 55, y: 14400 - y - 5, size: 16 })
    }
  }
  const source = new Document({
    sections: [
      {
        children: [
          new Paragraph({
            indent: { left: 720, firstLine: 360 },
            children: [
              new TextRun({
                text: 'Начало',
                bold: true,
                italics: true,
                color: '204080',
                highlight: 'magenta',
                font: 'Georgia',
                size: 36,
              }),
              new TextRun({ text: ' реплика', font: 'Arial', size: 24 }),
            ],
          }),
          new Paragraph('Следующая строка'),
        ],
      },
    ],
  })
  await Promise.all(
    [
      ['long.pdf', await pdf.save()],
      ['sample.docx', await Packer.toBuffer(source)],
      ['short.wav', signal(1, 375)],
      ['long.wav', signal(40, 750)],
    ].map(([name, data]) => writeFile(path.join(dir, name), data)),
  )
}
