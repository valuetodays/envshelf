package core

import (
	"github.com/valuetodays/envshelf/backend/internal/dotenv"
)

// Export prepares the complete collection using the single Compatible Dotenv
// serializer. The caller owns authorization, disclosure audit and commit.
func (t Tx) Export(id int64) ([]byte, []dotenv.ExportError, int, error) {
	vars, err := t.Variables(id)
	if err != nil {
		return nil, nil, 0, err
	}
	values := make(map[string]string, len(vars))
	for _, v := range vars {
		text, err := t.decrypt(v.ID)
		if err != nil {
			return nil, nil, 0, err
		}
		values[v.Key] = text
	}
	data, problems := dotenv.Serialize(values)
	return data, problems, len(vars), nil
}
