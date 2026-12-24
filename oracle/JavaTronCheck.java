// Runs the permission check of java-tron (WalletUtil.checkPermissionOperations) without its other classes.
// oracle/run.sh inserts the method, taken unchanged from the pinned commit.
import java.util.Random;

public class JavaTronCheck {
  record ByteString(byte[] bytes) {
    int size() { return bytes.length; }
    byte byteAt(int index) { return bytes[index]; }
  }
  record Permission(ByteString getOperations) {}
  record Contract(int type) {
    int getTypeValue() { return type; }
  }
  static class PermissionException extends Exception {
    PermissionException(String message) { super(message); }
  }

  // INSERT THE METHOD HERE

  static String hex(byte[] bytes) {
    StringBuilder text = new StringBuilder();
    for (byte value : bytes) text.append(String.format("%02x", value));
    return text.toString();
  }

  public static void main(String[] args) throws Exception {
    StringBuilder json = new StringBuilder("{\n  \"commit\": \"" + args[0] + "\",\n  \"singleBit\": [\n");
    // For each contract type, find the one-bit bitmap that java-tron accepts for it.
    for (int type = 0; type < 256; type++) {
      String found = null;
      for (int index = 0; index < 32; index++) {
        for (int bit = 0; bit < 8; bit++) {
          byte[] bytes = new byte[32];
          bytes[index] = (byte) (1 << bit);
          if (checkPermissionOperations(new Permission(new ByteString(bytes)), new Contract(type))) {
            if (found != null) throw new IllegalStateException("two bitmaps for type " + type);
            found = hex(bytes);
          }
        }
      }
      json.append("    \"" + found + "\"" + (type < 255 ? "," : "") + "\n");
    }
    json.append("  ],\n  \"random\": [\n");
    Random random = new Random(20261224);
    for (int round = 0; round < 40; round++) {
      byte[] bytes = new byte[32];
      random.nextBytes(bytes);
      StringBuilder allowed = new StringBuilder();
      for (int type = 0; type < 256; type++) {
        if (checkPermissionOperations(new Permission(new ByteString(bytes)), new Contract(type))) {
          allowed.append(allowed.length() == 0 ? "" : ",").append(type);
        }
      }
      json.append("    { \"operations\": \"" + hex(bytes) + "\", \"allowed\": [" + allowed + "] }" + (round < 39 ? "," : "") + "\n");
    }
    System.out.println(json + "  ]\n}");
  }
}
