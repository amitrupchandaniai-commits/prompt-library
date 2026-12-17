import { crc32, deflateRawSync } from "node:zlib"

// 1 January 2026, so the same files always give the same zip.
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1

/** A plain zip of [{ name, data }]. Enough for the extension, without adding a dependency. */
export function zipFiles(files) {
  const parts = []
  const directory = []
  let offset = 0
  for (const { name, data } of files) {
    const nameBytes = Buffer.from(name, "utf8")
    const packed = deflateRawSync(data)
    const common = Buffer.alloc(26)
    common.writeUInt16LE(20, 0) // version needed
    common.writeUInt16LE(0x0800, 2) // names are UTF-8
    common.writeUInt16LE(8, 4) // deflate
    common.writeUInt16LE(DOS_DATE, 8)
    common.writeUInt32LE(crc32(data), 10)
    common.writeUInt32LE(packed.length, 14)
    common.writeUInt32LE(data.length, 18)
    common.writeUInt16LE(nameBytes.length, 22)

    const local = Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), common, nameBytes, packed])
    const tail = Buffer.alloc(14)
    tail.writeUInt32LE(offset, 10)
    directory.push(Buffer.from("PK\x01\x02\x14\x00", "latin1"), common, tail, nameBytes)
    parts.push(local)
    offset += local.length
  }
  const directoryBytes = Buffer.concat(directory)
  const end = Buffer.alloc(22)
  end.write("PK\x05\x06", 0, "latin1")
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(directoryBytes.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, directoryBytes, end])
}
