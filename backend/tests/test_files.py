import io
import zipfile

import pytest
from PIL import Image

from app.models import ClaimFile
from app.services import files
from app.services.files import AttachmentRejected, clean_upload, document_text


def photo_with_location() -> bytes:
    image = Image.new("RGB", (2400, 1200), (120, 140, 200))
    exif = Image.Exif()
    exif[0x8825] = {2: (51.0, 30.0, 0.0)}  # GPS latitude
    exif[0x010F] = "PhoneMaker"
    out = io.BytesIO()
    image.save(out, format="JPEG", exif=exif)
    return out.getvalue()


def test_photo_is_accepted_scaled_down_and_stripped_of_metadata():
    original = photo_with_location()
    assert b"PhoneMaker" in original
    clean = clean_upload("IMG_0001.HEIC.jpeg", original)
    assert (clean.kind, clean.content_type, clean.file_name) == ("image", "image/jpeg", "IMG_0001.HEIC.jpg")
    with Image.open(io.BytesIO(clean.data)) as image:
        assert max(image.size) <= files.IMAGE_MAX_SIDE
        assert not image.getexif()
    assert b"PhoneMaker" not in clean.data


def test_png_is_accepted():
    out = io.BytesIO()
    Image.new("RGB", (10, 10)).save(out, format="PNG")
    assert clean_upload("scene.png", out.getvalue()).content_type == "image/jpeg"


@pytest.mark.parametrize("name, data", [
    ("photo.jpg", b"MZ\x90\x00 this is really a program"),
    ("notes.txt", b"\xff\xfe\x00 not utf-8 \xff"),
    ("archive.zip", b"PK\x03\x04 not a word file"),
    ("page.html", b"<script>alert(1)</script>"),
])
def test_files_are_judged_by_content_not_name(name, data):
    with pytest.raises(AttachmentRejected):
        clean_upload(name, data)


def test_broken_image_is_rejected():
    with pytest.raises(AttachmentRejected):
        clean_upload("photo.jpg", b"\xff\xd8\xff" + b"broken" * 10)


def test_oversized_and_empty_files_are_rejected():
    with pytest.raises(AttachmentRejected):
        clean_upload("big.pdf", b"%PDF-" + b"0" * files.MAX_FILE_BYTES)
    with pytest.raises(AttachmentRejected):
        clean_upload("empty.pdf", b"")


def test_unsafe_file_names_are_cleaned():
    clean = clean_upload("../../etc/<report>.txt", b"Statement")
    assert "/" not in clean.file_name and "<" not in clean.file_name and clean.file_name.endswith(".txt")


def docx_with(text: str) -> bytes:
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as archive:
        archive.writestr("[Content_Types].xml", "<Types/>")
        archive.writestr("word/document.xml",
                         f"<w:document><w:body><w:p><w:r><w:t>{text}</w:t></w:r></w:p></w:body></w:document>")
    return out.getvalue()


def test_word_and_text_documents_are_read():
    word = clean_upload("statement.docx", docx_with("The other car reversed into me."))
    assert word.kind == "document"
    stored = ClaimFile(claim_id="C", file_name=word.file_name, kind="document", content_type=word.content_type, data=word.data)
    assert document_text(stored) == "The other car reversed into me."

    text = clean_upload("witness.txt", "Witness:   saw it all.\n".encode())
    stored = ClaimFile(claim_id="C", file_name=text.file_name, kind="document", content_type=text.content_type, data=text.data)
    assert document_text(stored) == "Witness: saw it all."


def test_unreadable_pdf_gives_empty_text_not_an_error():
    stored = ClaimFile(claim_id="C", file_name="scan.pdf", kind="document", content_type="application/pdf", data=b"%PDF-1.4 junk")
    assert document_text(stored) == ""
