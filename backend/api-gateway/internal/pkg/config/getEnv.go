package config

import (
	"fmt"
	"os"

	"github.com/joho/godotenv"
	"github.com/spf13/cast"
)

type Config struct {
	GATEWAY_HTTP_PORT    string
	LIBRARY_GRPC_ADDRESS string
	STAFF_USERNAME       string
	STAFF_PASSWORD       string
	MINIO_PUBLIC_URL     string

	MINIO_ENDPOINT    string
	MINIO_ACCESS_KEY  string
	MINIO_SECRET_KEY  string
	MINIO_USE_SSL     bool
	MINIO_BUCKET_NAME string

	CORS_ALLOWED_ORIGINS   string
	READER_PUBLIC_URL      string
	READER_COOKIE_SECURE   bool
	READER_DEV_SETUP_LINKS bool
	SMTP_HOST              string
	SMTP_PORT              string
	SMTP_FROM              string
	SMTP_USERNAME          string
	SMTP_PASSWORD          string
	SMTP_TLS_MODE          string
}

func Load() Config {
	if err := godotenv.Load(); err != nil {
		fmt.Println("No .env file found")
	}

	config := Config{}

	config.LIBRARY_GRPC_ADDRESS = cast.ToString(get("LIBRARY_GRPC_ADDRESS", "localhost"+cast.ToString(get("LIBRARY_GRPC_PORT", ":50050"))))
	config.STAFF_USERNAME = os.Getenv("STAFF_USERNAME")
	config.STAFF_PASSWORD = os.Getenv("STAFF_PASSWORD")
	config.MINIO_PUBLIC_URL = os.Getenv("MINIO_PUBLIC_URL")
	config.GATEWAY_HTTP_PORT = cast.ToString(get("GATEWAY_HTTP_PORT", ":8088"))

	config.MINIO_ENDPOINT = cast.ToString(get("MINIO_ENDPOINT", "localhost:9000"))
	config.MINIO_ACCESS_KEY = os.Getenv("MINIO_ACCESS_KEY")
	config.MINIO_SECRET_KEY = os.Getenv("MINIO_SECRET_KEY")
	config.MINIO_USE_SSL = cast.ToBool(get("MINIO_USE_SSL", false))
	config.MINIO_BUCKET_NAME = cast.ToString(get("MINIO_BUCKET_NAME", "files-bucket"))

	config.CORS_ALLOWED_ORIGINS = cast.ToString(get("CORS_ALLOWED_ORIGINS", "http://localhost:3000,http://localhost:5173,http://localhost:5174"))

	config.READER_PUBLIC_URL = cast.ToString(get("READER_PUBLIC_URL", "http://localhost:5173"))
	config.READER_COOKIE_SECURE = cast.ToBool(get("READER_COOKIE_SECURE", false))
	config.READER_DEV_SETUP_LINKS = cast.ToBool(get("READER_DEV_SETUP_LINKS", false))
	config.SMTP_HOST = os.Getenv("SMTP_HOST")
	config.SMTP_PORT = cast.ToString(get("SMTP_PORT", "587"))
	config.SMTP_FROM = os.Getenv("SMTP_FROM")
	config.SMTP_USERNAME = os.Getenv("SMTP_USERNAME")
	config.SMTP_PASSWORD = os.Getenv("SMTP_PASSWORD")
	config.SMTP_TLS_MODE = cast.ToString(get("SMTP_TLS_MODE", "starttls"))
	return config
}

func get(key string, defaultValue any) any {
	val, exists := os.LookupEnv(key)

	if exists {
		return val
	}

	return defaultValue
}
