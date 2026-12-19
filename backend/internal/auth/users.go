package auth

import (
	"database/sql"
	"net/netip"
)

func available(tx *sql.Tx, name string, id int64) error {
	if !usernamePattern.MatchString(name) {
		return ErrUsername
	}
	var taken bool
	if err := tx.QueryRow("SELECT EXISTS(SELECT 1 FROM users WHERE username=? AND id<>?)", name, id).Scan(&taken); err != nil {
		return err
	}
	if taken {
		return ErrConflict
	}
	return nil
}

func revoke(tx *sql.Tx, id int64) error {
	_, err := tx.Exec("DELETE FROM sessions WHERE user_id=?", id)
	return err
}

func setPassword(tx *sql.Tx, id int64, password string, now int64) error {
	if err := ValidateNewPassword(password); err != nil {
		return err
	}
	hash, err := hashPassword(password)
	if err != nil {
		return err
	}
	if _, err := tx.Exec("UPDATE users SET password_hash=?,updated_at=? WHERE id=?", hash, now, id); err != nil {
		return err
	}
	return revoke(tx, id)
}

func rename(tx *sql.Tx, id int64, name string, now int64) error {
	if err := available(tx, name, id); err != nil {
		return err
	}
	_, err := tx.Exec("UPDATE users SET username=?,updated_at=? WHERE id=?", name, now, id)
	return err
}

func (s *Service) ChangeOwn(token, current string, username, password *string, source ...netip.Addr) error {
	return s.Authorized(token, func(tx *sql.Tx, u User, now int64) error {
		if (username == nil) == (password == nil) {
			return ErrInvalid
		}
		if !s.allow(u.Username) {
			return ErrLimited
		}
		var hash string
		if err := tx.QueryRow("SELECT password_hash FROM users WHERE id=?", u.ID).Scan(&hash); err != nil {
			return err
		}
		action := "change_username"
		if password != nil {
			action = "change_password"
		}
		if credentialBounds(current) != nil || !matches(hash, current) {
			return finish(tx, now, u, action, u.ID, ErrCredentials, source...)
		}
		var err error
		if password != nil {
			err = setPassword(tx, u.ID, *password, now)
		} else {
			err = rename(tx, u.ID, *username, now)
		}
		if err != nil {
			return err
		}
		return finish(tx, now, u, action, u.ID, nil, source...)
	})
}

func (s *Service) Create(token, name, password string, source ...netip.Addr) (User, error) {
	var u User
	err := s.Authorized(token, func(tx *sql.Tx, actor User, now int64) error {
		if err := ValidateNewPassword(password); err != nil {
			return err
		}
		if err := available(tx, name, 0); err != nil {
			return err
		}
		hash, err := hashPassword(password)
		if err != nil {
			return err
		}
		res, err := tx.Exec("INSERT INTO users(username,password_hash,enabled,created_at,updated_at) VALUES(?,?,?,?,?)", name, hash, true, now, now)
		if err != nil {
			return err
		}
		id, err := res.LastInsertId()
		if err != nil {
			return err
		}
		u = User{id, name, true}
		return finish(tx, now, actor, "create", id, nil, source...)
	})
	return u, err
}

type Update struct {
	Username *string `json:"username"`
	Enabled  *bool   `json:"enabled"`
}

func (s *Service) manage(token string, id int64, action string, source []netip.Addr, apply func(*sql.Tx, int64) error) error {
	return s.Authorized(token, func(tx *sql.Tx, actor User, now int64) error {
		if id == 1 || id == actor.ID {
			return ErrForbidden
		}
		var found bool
		if err := tx.QueryRow("SELECT EXISTS(SELECT 1 FROM users WHERE id=?)", id).Scan(&found); err != nil {
			return err
		}
		if !found {
			return ErrNotFound
		}
		if err := apply(tx, now); err != nil {
			return err
		}
		return finish(tx, now, actor, action, id, nil, source...)
	})
}

func (s *Service) Update(token string, id int64, change Update, source ...netip.Addr) error {
	action := "rename"
	if change.Enabled != nil {
		action = "disable"
		if *change.Enabled {
			action = "enable"
		}
		if change.Username != nil {
			action = "rename_and_" + action
		}
	}
	return s.manage(token, id, action, source, func(tx *sql.Tx, now int64) error {
		if change.Username == nil && change.Enabled == nil {
			return ErrInvalid
		}
		if change.Username != nil {
			if err := rename(tx, id, *change.Username, now); err != nil {
				return err
			}
		}
		if change.Enabled != nil {
			if _, err := tx.Exec("UPDATE users SET enabled=?,updated_at=? WHERE id=?", *change.Enabled, now, id); err != nil {
				return err
			}
			if !*change.Enabled {
				return revoke(tx, id)
			}
		}
		return nil
	})
}

func (s *Service) Reset(token string, id int64, password string, source ...netip.Addr) error {
	return s.manage(token, id, "reset_password", source, func(tx *sql.Tx, now int64) error {
		return setPassword(tx, id, password, now)
	})
}

func (s *Service) Delete(token string, id int64, source ...netip.Addr) error {
	return s.manage(token, id, "delete", source, func(tx *sql.Tx, _ int64) error {
		_, err := tx.Exec("DELETE FROM users WHERE id=?", id)
		return err
	})
}
