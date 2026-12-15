// Package dbbackup creates a consistent, native snapshot of the primary database.
package dbbackup

import (
	"context"
	"database/sql"
	"errors"
	"net"
	"net/url"
	"os"
	"os/exec"
	"strings"
	"sync/atomic"

	"github.com/go-sql-driver/mysql"
)

var busy atomic.Bool
var ErrBusy = errors.New("database backup in progress")

// Format returns the native restore format and any required server-side executable.
func Format(engine string) (string, string) {
	switch engine {
	case "sqlite":
		return "db", ""
	case "mysql":
		return "sql", "mysqldump"
	case "postgres":
		return "dump", "pg_dump"
	default:
		return "", ""
	}
}

// Export keeps the concurrency slot until the transfer finishes. The temporary
// file is private and removed on failure, cancellation and successful download.
func Export(ctx context.Context, db *sql.DB, engine, dsn string, send func(*os.File, int64) error) error {
	if !busy.CompareAndSwap(false, true) {
		return ErrBusy
	}
	defer busy.Store(false)
	file, err := os.CreateTemp("", "new-api-backup-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	defer file.Close()
	if engine == "sqlite" {
		// Copy the live connection's snapshot, including committed WAL pages.
		if _, err = db.ExecContext(ctx, "VACUUM main INTO ?", file.Name()); err != nil {
			return err
		}
	} else {
		cmd, err := dumpCommand(ctx, engine, dsn)
		if err != nil {
			return err
		}
		cmd.Stdout = file
		if err = cmd.Run(); err != nil {
			return err
		}
	}
	info, err := file.Stat()
	if err != nil {
		return err
	}
	if info.Size() == 0 {
		return errors.New("empty database snapshot")
	}
	if _, err = file.Seek(0, 0); err != nil {
		return err
	}
	if err = ctx.Err(); err != nil {
		return err
	}
	return send(file, info.Size())
}

func dumpCommand(ctx context.Context, engine, dsn string) (*exec.Cmd, error) {
	invalid := errors.New("unsupported database backup configuration")
	_, tool := Format(engine)
	// Avoid passing application secrets to child processes. Never put passwords in argv.
	env := []string{"PATH=" + os.Getenv("PATH"), "SystemRoot=" + os.Getenv("SystemRoot"), "TMPDIR=" + os.TempDir()}
	var args []string
	switch engine {
	case "mysql":
		cfg, err := mysql.ParseDSN(dsn)
		if err != nil || cfg.DBName == "" || strings.HasPrefix(cfg.DBName, "-") || cfg.User == "" {
			return nil, invalid
		}
		args = []string{"--no-defaults", "--single-transaction", "--quick", "--hex-blob", "--no-tablespaces", "--set-gtid-purged=OFF", "--routines", "--events", "--user=" + cfg.User}
		switch cfg.Net {
		case "tcp", "tcp4", "tcp6":
			host, port, err := net.SplitHostPort(cfg.Addr)
			if err != nil {
				return nil, invalid
			}
			args = append(args, "--protocol=TCP", "--host="+host, "--port="+port)
		case "unix":
			args = append(args, "--protocol=SOCKET", "--socket="+cfg.Addr)
		default:
			return nil, invalid
		}
		switch cfg.TLSConfig {
		case "true":
			args = append(args, "--ssl-mode=VERIFY_IDENTITY")
		case "skip-verify":
			args = append(args, "--ssl-mode=REQUIRED")
		case "", "false", "preferred":
		default:
			return nil, invalid
		}
		env = append(env, "MYSQL_PWD="+cfg.Passwd)
		args = append(args, cfg.DBName)
	case "postgres":
		u, err := url.Parse(dsn)
		if err != nil || (u.Scheme != "postgres" && u.Scheme != "postgresql") || u.User == nil || u.User.Username() == "" || len(u.Path) < 2 || u.Hostname() == "" {
			return nil, invalid
		}
		password, _ := u.User.Password()
		env = append(env, "PGHOST="+u.Hostname(), "PGUSER="+u.User.Username(), "PGPASSWORD="+password, "PGDATABASE="+u.Path[1:])
		if u.Port() != "" {
			env = append(env, "PGPORT="+u.Port())
		}
		for key, values := range u.Query() {
			switch key {
			case "sslmode", "sslrootcert", "sslcert", "sslkey", "connect_timeout", "channel_binding", "application_name":
				env = append(env, "PG"+strings.ToUpper(key)+"="+values[0])
			case "timezone", "TimeZone", "search_path":
			default:
				return nil, invalid
			}
		}
		args = []string{"--format=custom", "--no-password"}
	default:
		return nil, invalid
	}
	cmd := exec.CommandContext(ctx, tool, args...)
	cmd.Env = env
	return cmd, nil
}
