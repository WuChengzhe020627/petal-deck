//! Pure, local extraction. An unreadable document is still a usable vault file.
use super::media::asset_type;
use calamine::{Data, Reader, Xlsx};
use quick_xml::{escape::unescape, events::Event};
use std::fmt::Write;
use std::io::{BufRead, BufReader, Cursor, Read};
use std::path::Path;
use zip::ZipArchive;

const MIB: usize = 1024 * 1024;
const MAX_FILE: usize = 128 * MIB;
const MAX_UNPACKED: usize = 256 * MIB;
const MAX_TEXT: usize = 32 * MIB;

enum Format {
    Pdf,
    Docx,
    Xlsx,
    Text,
}

impl Format {
    fn for_name(name: &str) -> Option<Self> {
        let (ext, mime) = asset_type(Path::new(name))?;
        match ext.as_str() {
            "pdf" => Some(Self::Pdf),
            "docx" => Some(Self::Docx),
            "xlsx" => Some(Self::Xlsx),
            _ if mime.starts_with("text/") || mime == "application/json" => Some(Self::Text),
            _ => None,
        }
    }

    fn extract(&self, bytes: &[u8]) -> Option<String> {
        if bytes.len() > MAX_FILE {
            return None;
        }
        // Failed third-party parsers must not abort imports or poison the DB lock.
        let mut text = std::panic::catch_unwind(|| match self {
            Self::Pdf => pdf(bytes),
            Self::Docx => docx(bytes),
            Self::Xlsx => xlsx(bytes),
            Self::Text => Some(plain(bytes)),
        })
        .ok()??;
        text.truncate(text.floor_char_boundary(MAX_TEXT));
        if text.contains('\0') {
            text = text.replace('\0', " ");
        }
        Some(text)
    }
}

pub(super) fn supported(name: &str) -> bool {
    Format::for_name(name).is_some()
}

pub(super) fn from_file(name: &str, path: &Path, size: u64) -> Option<String> {
    if size > MAX_FILE as u64 {
        return None;
    }
    // Skip images and unsupported binary formats without reading their contents.
    let format = Format::for_name(name)?;
    let mut source = BufReader::new(std::fs::File::open(path).ok()?);
    let limit = if matches!(format, Format::Text) {
        // Bound the prefix by the decoded-text limit, allowing for a BOM and
        // a final partial code point. The complete file remains in the vault.
        match source.fill_buf().ok()? {
            [0xff, 0xfe, ..] | [0xfe, 0xff, ..] => MAX_TEXT * 2 + 4,
            _ => MAX_TEXT + 6,
        }
    } else {
        MAX_FILE + 1
    };
    let mut bytes = Vec::with_capacity((size as usize).min(limit));
    source.take(limit as u64).read_to_end(&mut bytes).ok()?;
    format.extract(&bytes)
}

pub(crate) fn extract(name: &str, bytes: &[u8]) -> Option<String> {
    Format::for_name(name)?.extract(bytes)
}

fn plain(bytes: &[u8]) -> String {
    if bytes.starts_with(&[0xff, 0xfe]) || bytes.starts_with(&[0xfe, 0xff]) {
        let decode = if bytes[0] == 0xff {
            u16::from_le_bytes
        } else {
            u16::from_be_bytes
        };
        let words = bytes[2..].as_chunks::<2>().0.iter().copied().map(decode);
        char::decode_utf16(words)
            .map(|c| c.unwrap_or(char::REPLACEMENT_CHARACTER))
            .collect()
    } else {
        String::from_utf8_lossy(bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes)).into_owned()
    }
}

fn pdf(bytes: &[u8]) -> Option<String> {
    let doc = lopdf::Document::load_mem_with_options(
        bytes,
        lopdf::LoadOptions {
            max_decompressed_size: Some(MAX_TEXT),
            ..Default::default()
        },
    )
    .ok()?;
    let pages: Vec<_> = doc.get_pages().into_keys().collect();
    let mut text = String::new();
    // Retain valid runs even if one font or page is unreadable.
    for batch in pages.chunks(32) {
        for run in doc
            .extract_text_chunks_with_limit(batch, MAX_TEXT)
            .into_iter()
            .flatten()
        {
            text.push_str(&run);
            if text.len() >= MAX_TEXT {
                return Some(text);
            }
        }
    }
    Some(text)
}

fn office(bytes: &[u8]) -> Option<ZipArchive<Cursor<&[u8]>>> {
    let mut zip = ZipArchive::new(Cursor::new(bytes)).ok()?;
    let mut remaining = MAX_UNPACKED as u64;
    for i in 0..zip.len() {
        remaining = remaining.checked_sub(zip.by_index_raw(i).ok()?.size())?;
    }
    Some(zip)
}

fn docx(bytes: &[u8]) -> Option<String> {
    let mut zip = office(bytes)?;
    let mut xml = String::new();
    zip.by_name("word/document.xml")
        .ok()?
        .take((MAX_UNPACKED + 1) as u64)
        .read_to_string(&mut xml)
        .ok()?;
    if xml.len() > MAX_UNPACKED {
        return None;
    }
    let mut reader = quick_xml::Reader::from_str(&xml);
    let mut text = String::new();
    // Join adjacent runs without inserting spaces in the middle of styled words.
    while text.len() < MAX_TEXT {
        match reader.read_event().ok()? {
            Event::Start(tag) if tag.local_name().as_ref() == "t" => {
                let run = reader.read_text(tag.name()).ok()?;
                text.push_str(&unescape(&run).ok()?);
            }
            Event::Empty(tag) if matches!(tag.local_name().as_ref(), "tab" | "br" | "cr") => {
                text.push(' ')
            }
            Event::End(tag) if tag.local_name().as_ref() == "p" => text.push('\n'),
            Event::Eof => break,
            _ => {}
        }
    }
    Some(text)
}

fn xlsx(bytes: &[u8]) -> Option<String> {
    office(bytes)?;
    let mut book = Xlsx::new(Cursor::new(bytes)).ok()?;
    let mut text = String::new();
    for name in book.sheet_names() {
        let Ok(mut sheet) = book.worksheet_cells_reader(&name) else {
            continue;
        };
        writeln!(text, "{name}").ok()?;
        // Stream sparse sheets instead of allocating their rectangular extent.
        while let Ok(Some(cell)) = sheet.next_cell() {
            writeln!(text, "{}", Data::from(cell.get_value().clone())).ok()?;
            if text.len() >= MAX_TEXT {
                return Some(text);
            }
        }
    }
    Some(text)
}
