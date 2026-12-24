package core

import (
	"github.com/valuetodays/envshelf/backend/internal/dotenv"
)

// Export prepares the complete collection using the single Compatible Dotenv
// serializer. The caller owns authorization, disclosure audit and commit.
func (t Tx) Export(id int64) ([]byte, []dotenv.ExportError, int, error) {
	c, err := t.getCollection(id)
	if err != nil {
		return nil, nil, 0, err
	}
	values := make(map[string]string, c.Variables)
	if err := t.visitDecryptedVariables(id, func(_ int64, key, value string) {
		values[key] = value
	}); err != nil {
		return nil, nil, 0, err
	}
	data, problems := dotenv.Serialize(values)
	return data, problems, len(values), nil
}
