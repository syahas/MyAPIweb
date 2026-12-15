package controller

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/service/dbbackup"
	"github.com/gin-gonic/gin"
)

func DatabaseBackupInfo(c *gin.Context) {
	engine := string(common.MainDatabaseType())
	ext, tool := dbbackup.Format(engine)
	available := ext != ""
	if tool != "" {
		_, err := exec.LookPath(tool)
		available = err == nil
	}
	common.ApiSuccess(c, gin.H{"engine": engine, "extension": ext, "tool": tool, "available": available})
}

func DownloadDatabaseBackup(c *gin.Context) {
	if _, ok := middleware.GetSessionAuthIdentity(c); !ok || c.GetInt("role") != common.RoleRootUser {
		c.AbortWithStatus(http.StatusForbidden)
		return
	}
	if middleware.RequireSecurityProof(c, service.VerificationOperation{Scope: service.VerificationScopeDatabaseBackup}) == nil {
		return
	}
	engine := string(common.MainDatabaseType())
	ext, _ := dbbackup.Format(engine)
	ctx, cancel := context.WithTimeout(c.Request.Context(), 30*time.Minute)
	defer cancel()
	db, err := model.DB.DB()
	if err == nil {
		err = dbbackup.Export(ctx, db, engine, os.Getenv("SQL_DSN"), func(file *os.File, size int64) error {
			name := fmt.Sprintf("new-api-%s-%s.%s", engine, time.Now().UTC().Format("20060102-150405Z"), ext)
			c.Header("Content-Disposition", "attachment; filename="+name)
			c.Header("Content-Type", "application/octet-stream")
			c.Header("X-Content-Type-Options", "nosniff")
			c.Header("Content-Length", fmt.Sprint(size))
			_, copyErr := io.CopyN(c.Writer, file, size)
			return copyErr
		})
	}
	recordManageAudit(c, "database.backup", map[string]any{"engine": engine, "completed": err == nil})
	if err != nil && !c.Writer.Written() {
		status := http.StatusInternalServerError
		if errors.Is(err, dbbackup.ErrBusy) {
			status = http.StatusConflict
		}
		c.AbortWithStatusJSON(status, gin.H{"success": false, "message": "Database backup failed"})
	}
}
