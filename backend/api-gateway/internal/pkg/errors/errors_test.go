package errors

import (
	"encoding/json"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

func TestBorrowerLimitResponse(t *testing.T) {
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	HandleGRPCError(c, status.Error(codes.AlreadyExists, "borrower already has an outstanding book"), "Create borrowing")
	var response ErrorResponse
	if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	if w.Code != 409 || response.Code != "borrower_limit_reached" {
		t.Fatalf("response %d: %+v", w.Code, response)
	}
}
