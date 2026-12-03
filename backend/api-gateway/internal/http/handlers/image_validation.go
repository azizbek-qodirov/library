package handlers

import (
	"fmt"
	_ "golang.org/x/image/webp"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"io"
)

// Sniffing the MIME signature alone also accepts truncated files. Decode only
// after checking dimensions, so compressed images cannot allocate unbounded RAM.
func validateCoverImage(file io.ReadSeeker) error {
	if _, err := file.Seek(0, io.SeekStart); err != nil {
		return fmt.Errorf("could not read image")
	}
	config, _, err := image.DecodeConfig(file)
	if err != nil {
		return fmt.Errorf("image data is invalid or incomplete")
	}
	const maxPixels = 20_000_000
	if config.Width <= 0 || config.Height <= 0 || config.Width > 10000 || config.Height > 10000 || config.Width > maxPixels/config.Height {
		return fmt.Errorf("image dimensions exceed the limit of 20 million pixels and 10000 pixels per side")
	}
	if _, err = file.Seek(0, io.SeekStart); err != nil {
		return fmt.Errorf("could not read image")
	}
	if _, _, err = image.Decode(file); err != nil {
		return fmt.Errorf("image data is invalid or incomplete")
	}
	return nil
}
