package handlers

import (
	"bytes"
	"encoding/binary"
	"hash/crc32"
	"image"
	"image/gif"
	"image/jpeg"
	"image/png"
	"strings"
	"testing"
)

func TestCoverValidation(t *testing.T) {
	var valid bytes.Buffer
	if err := png.Encode(&valid, image.NewRGBA(image.Rect(0, 0, 2, 2))); err != nil {
		t.Fatal(err)
	}
	for _, x := range []struct {
		name  string
		data  []byte
		valid bool
	}{{"PNG", valid.Bytes(), true}, {"truncated signature", []byte("\x89PNG\r\n\x1a\n"), false}, {"truncated pixels", valid.Bytes()[:len(valid.Bytes())/2], false}, {"SVG", []byte("<svg><script>alert(1)</script></svg>"), false}, {"text", []byte("not an image"), false}} {
		t.Run(x.name, func(t *testing.T) {
			err := validateCoverImage(bytes.NewReader(x.data))
			if (err == nil) != x.valid {
				t.Fatalf("valid=%v err=%v", x.valid, err)
			}
		})
	}
}

func TestCoverSupportedFormats(t *testing.T) {
	picture := image.NewRGBA(image.Rect(0, 0, 2, 2))
	for name, encode := range map[string]func(*bytes.Buffer) error{
		"JPEG": func(b *bytes.Buffer) error { return jpeg.Encode(b, picture, nil) },
		"GIF":  func(b *bytes.Buffer) error { return gif.Encode(b, picture, nil) },
	} {
		t.Run(name, func(t *testing.T) {
			var data bytes.Buffer
			if err := encode(&data); err != nil {
				t.Fatal(err)
			}
			if err := validateCoverImage(bytes.NewReader(data.Bytes())); err != nil {
				t.Fatal(err)
			}
		})
	}
}

func TestCoverRejectsHugeDimensionsBeforeDecodingPixels(t *testing.T) {
	var data bytes.Buffer
	if err := png.Encode(&data, image.NewRGBA(image.Rect(0, 0, 2, 2))); err != nil {
		t.Fatal(err)
	}
	for _, dimensions := range [][2]uint32{{10001, 1}, {10000, 10000}} {
		blob := append([]byte(nil), data.Bytes()...)
		binary.BigEndian.PutUint32(blob[16:20], dimensions[0])
		binary.BigEndian.PutUint32(blob[20:24], dimensions[1])
		binary.BigEndian.PutUint32(blob[29:33], crc32.ChecksumIEEE(blob[12:29]))
		if err := validateCoverImage(bytes.NewReader(blob)); err == nil || !strings.Contains(err.Error(), "dimensions") {
			t.Fatalf("huge dimensions must be rejected before decoding: %v", err)
		}
	}
}
