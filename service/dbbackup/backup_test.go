package dbbackup

import (
	"bytes"
	"database/sql"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"testing"

	_ "github.com/glebarez/go-sqlite"
	"github.com/stretchr/testify/require"
)

func TestSQLiteBackup(t *testing.T) {
	ctx := t.Context()
	dir := t.TempDir()
	db, err := sql.Open("sqlite", filepath.Join(dir, "live.db")+"?_pragma=journal_mode(WAL)")
	require.NoError(t, err)
	defer db.Close()
	_, err = db.Exec("CREATE TABLE snapshot_test(value TEXT); INSERT INTO snapshot_test VALUES ('已到账')")
	require.NoError(t, err)
	path := filepath.Join(dir, "restore.db")
	var temp string
	err = Export(ctx, db, "sqlite", "", func(f *os.File, n int64) error {
		temp = f.Name()
		require.ErrorIs(t, Export(ctx, db, "sqlite", "", nil), ErrBusy)
		data, err := io.ReadAll(f)
		require.NoError(t, err)
		require.Len(t, data, int(n))
		return os.WriteFile(path, data, 0600)
	})
	require.NoError(t, err)
	_, err = os.Stat(temp)
	require.ErrorIs(t, err, os.ErrNotExist)
	restored, err := sql.Open("sqlite", path)
	require.NoError(t, err)
	defer restored.Close()
	var result string
	require.NoError(t, restored.QueryRow("PRAGMA integrity_check").Scan(&result))
	require.Equal(t, "ok", result)
	require.NoError(t, restored.QueryRow("SELECT value FROM snapshot_test").Scan(&result))
	require.Equal(t, "已到账", result)
	require.NoError(t, db.QueryRow("SELECT sqlite_version()").Scan(&result))
	t.Log(result)
}

// Run inside a disposable database container with its native client tools.
func TestNativeBackupRoundTrip(t *testing.T) {
	engine := os.Getenv("BACKUP_TEST_ENGINE")
	if engine == "" {
		t.Skip("requires an isolated MySQL or PostgreSQL container")
	}
	var dsn, client string
	var args []string
	role := "backupcheck"
	password := os.Getenv("BACKUP_TEST_PASSWORD")
	switch engine {
	case "mysql":
		dsn = role + ":" + password + "@tcp(127.0.0.1:3306)/backupcheck"
		client = "mysql"
		args = []string{"-h127.0.0.1", "-ubackupcheck", "-N", "backupcheck"}
		t.Setenv("MYSQL_PWD", password)
	case "postgres":
		dsn = "postgres://backupcheck:" + password + "@127.0.0.1:5432/backupcheck?sslmode=disable"
		client = "psql"
		args = []string{"-h", "127.0.0.1", "-U", "backupcheck", "-d", "backupcheck", "-At", "-v", "ON_ERROR_STOP=1"}
		t.Setenv("PGPASSWORD", password)
	default:
		t.Fatal("unexpected test engine")
	}
	run := func(program string, params []string, input []byte) string {
		cmd := exec.CommandContext(t.Context(), program, params...)
		cmd.Stdin = bytes.NewReader(input)
		out, err := cmd.CombinedOutput()
		require.NoError(t, err, "%s", out)
		return string(out)
	}
	t.Log(run(client, args, []byte("SELECT version();")))
	run(client, args, []byte("CREATE TABLE backup_fixture(id INT PRIMARY KEY); INSERT INTO backup_fixture VALUES (739);"))
	var data []byte
	err := Export(t.Context(), nil, engine, dsn, func(f *os.File, size int64) error {
		var readErr error
		data, readErr = io.ReadAll(f)
		return readErr
	})
	require.NoError(t, err)
	run(client, args, []byte("DROP TABLE backup_fixture;"))
	if engine == "mysql" {
		run(client, args, data)
	} else {
		run("pg_restore", []string{"-h", "127.0.0.1", "-U", "backupcheck", "-d", "backupcheck", "--exit-on-error"}, data)
	}
	require.Contains(t, run(client, args, []byte("SELECT id FROM backup_fixture;")), "739")
	run(client, args, []byte("DROP TABLE backup_fixture;"))
}
