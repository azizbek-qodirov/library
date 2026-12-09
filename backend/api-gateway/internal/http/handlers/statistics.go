package handlers

import (
	"context"
	"github.com/gin-gonic/gin"
	"library-gateway/internal/pkg/errors"
	pb "library-gateway/internal/pkg/genproto"
	"time"
)

func (h *HTTPHandler) GetStatistics(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	ctx, cancel := context.WithTimeout(c.Request.Context(), 25*time.Second)
	defer cancel()
	result, err := h.StatisticsS.GetStatistics(ctx, &pb.StatisticsReq{FromDate: c.Query("from_date"), ToDate: c.Query("to_date"), Interval: c.Query("interval"), Role: c.Query("role"), BookId: c.Query("book_id")})
	if err != nil {
		errors.HandleGRPCError(c, err, "Load statistics")
		return
	}
	c.JSON(200, result)
}
