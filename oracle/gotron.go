// Writes what gotron-sdk v0.27.1 reads from a set of operations bitmaps.
package main

import (
	"encoding/hex"
	"encoding/json"
	"math/rand"
	"os"
	"sort"

	"github.com/fbsobreira/gotron-sdk/pkg/client"
	"github.com/fbsobreira/gotron-sdk/pkg/proto/core"
)

type vector struct {
	Operations string   `json:"operations"`
	Names      []string `json:"names"`
}

func main() {
	bits := []int32{}
	for bit := range core.Transaction_Contract_ContractType_name {
		bits = append(bits, bit)
	}
	sort.Slice(bits, func(i, j int) bool { return bits[i] < bits[j] })

	vectors := []vector{}
	add := func(bitmap []byte) {
		allowed, err := client.PermissionOperations(bitmap)
		if err != nil {
			panic(err)
		}
		names := []string{}
		for name := range allowed {
			names = append(names, name)
		}
		sort.Strings(names)
		vectors = append(vectors, vector{hex.EncodeToString(bitmap), names})
	}
	add(make([]byte, 32))
	for _, bit := range bits {
		bitmap := make([]byte, 32)
		bitmap[bit/8] |= 1 << (bit % 8)
		add(bitmap)
	}
	random := rand.New(rand.NewSource(20261224))
	for round := 0; round < 40; round++ {
		bitmap := make([]byte, 32)
		for _, bit := range bits {
			if random.Intn(2) == 1 {
				bitmap[bit/8] |= 1 << (bit % 8)
			}
		}
		add(bitmap)
	}
	out := json.NewEncoder(os.Stdout)
	out.SetIndent("", " ")
	if err := out.Encode(map[string]any{"version": "v0.27.1", "types": core.Transaction_Contract_ContractType_value, "vectors": vectors}); err != nil {
		panic(err)
	}
}
