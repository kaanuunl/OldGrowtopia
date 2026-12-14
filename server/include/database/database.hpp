#pragma once

#include <mysql/mysql.h>

extern MYSQL *db;
extern unsigned long db_write_errors;

// The game loop owns the database connection. A transfer commits all writes
// together; a failed statement rolls the entire transfer back.
class db_transaction
{
    unsigned long errors{db_write_errors};
    bool active{};
public:
    db_transaction() : active(mysql_query(db, "START TRANSACTION") == 0) {}
    ~db_transaction() { if (active) mysql_query(db, "ROLLBACK"); }
    explicit operator bool() const { return active; }
    bool commit()
    {
        if (!active || errors != db_write_errors) return false;
        if (mysql_commit(db)) return false;
        active = false;
        return true;
    }
};

extern void mysql_connect();

class hStmt
{
public:
    hStmt(const std::string &query);
   ~hStmt();

    hStmt           (const hStmt &) = delete;
    hStmt &operator=(const hStmt &) = delete;

    void bind_param(MYSQL_BIND *param);
    void execute();
    void fetch();

    /* https://dev.mysql.com/doc/mysql-errors/8.4/en/client-error-reference.html */
    void log_err() { ++db_write_errors; std::fprintf(stderr, "[MariaDB] %s\n", mysql_error(db)); }

    MYSQL_STMT *pStmt;
};

struct blob
{
    /*
      BOUNDS-CHECKED READING.

      Readers used to not check whether `pos` was inside the data: a corrupt or
      old-format record made them read past the end of the data in memory
      (garbage data, a crash). Now an overflowing read returns zero, `pos` is
      pinned to the end and `broken()` becomes true.
    */
    bool take(int &pos, std::size_t n)
    {
        if (pos < 0 || (std::size_t)pos + n > mData.size())
        {
            pos = (int)mData.size();
            mBroken = true;
            return false;
        }
        return true;
    }
    void read_string(std::string &val, int &pos)
    {
        short len{};
        read_i16(len, pos);
        if (len < 0 || !take(pos, (std::size_t)len)) { val.clear(); return; }

        val.resize(len);
        memcpy(val.data(), mData.data() + pos, len);
        pos += len;
    }
    void read_u32(u_int &val, int &pos)
    {
        if (!take(pos, sizeof(u_int))) { val = 0; return; }
        memcpy(&val, mData.data()+pos, sizeof(u_int));
        pos += sizeof(u_int);
    }
    void read_i32(int &val, int &pos)
    {
        if (!take(pos, sizeof(int))) { val = 0; return; }
        memcpy(&val, mData.data()+pos, sizeof(int));
        pos += sizeof(int);
    }
    void read_i16(short &val, int &pos)
    {
        if (!take(pos, sizeof(short))) { val = 0; return; }
        memcpy(&val, mData.data()+pos, sizeof(short));
        pos += sizeof(short);
    }
    void read_i8(char &val, int &pos)
    {
        if (!take(pos, sizeof(u_char))) { val = 0; return; }
        memcpy(&val, mData.data()+pos, sizeof(u_char));
        pos += sizeof(u_char);
    }
    void read_u8(u_char &val, int &pos)
    {
        if (!take(pos, sizeof(u_char))) { val = 0; return; }
        memcpy(&val, mData.data()+pos, sizeof(u_char));
        pos += sizeof(u_char);
    }
    void u8(u_char val) {
        mData.push_back(val);
    }
    void f32(float val) {
        int size = mData.size();
        mData.resize(size + sizeof(float));
        memcpy(mData.data() + size, &val, sizeof(float));
    }
    void i32(int val) {
        int size = mData.size();
        mData.resize(size + sizeof(int));
        memcpy(mData.data() + size, &val, sizeof(int));
    }
    void u32(u_int val) {
        int size = mData.size();
        mData.resize(size + sizeof(u_int));
        memcpy(mData.data() + size, &val, sizeof(u_int));
    }
    void i16(short val) {
        int size = mData.size();
        mData.resize(size + sizeof(short));
        memcpy(mData.data() + size, &val, sizeof(short));
    }
    void push_back(const blob &blob) 
    { 
        const auto &data = blob.data();
        
        mData.insert(mData.end(), data.cbegin(), data.cend());
    }
    const std::vector<u_char> &data() const noexcept { 
        return mData; 
    }
    std::vector<u_char> &data() noexcept {
        return mData;
    }
    [[nodiscard]] constexpr std::size_t size() const noexcept { 
        return mData.size(); 
    }
    constexpr void resize(std::size_t __new_size)
    {
        mData.resize(__new_size);
    }
    /** Did a read run past the data (the record is corrupt/incomplete). */
    [[nodiscard]] bool broken() const noexcept { return mBroken; }

private:
    std::vector<u_char> mData;
    bool mBroken{false};
};

/*
  TEXT/BLOB THAT DOES NOT FIT THE BUFFER IS READ IN FULL.

  `make_bind_out` allocates a fixed-size buffer (60 000 bytes for a blob).
  When a world with many signs, trees or items on the ground exceeds it, the
  record was TRUNCATED, the rest was filled with zeros and the last part of the
  world was erased on the next load. If truncation occurs, the row is read
  again with its real size.
*/
template<typename T>
void fetch_whole(MYSQL_STMT *stmt, MYSQL_BIND &bind, u_long &length, T &value)
{
    const int rc = mysql_stmt_fetch(stmt);
    if (rc == 1)
    {
        std::fprintf(stderr, "[MariaDB] %s\n", mysql_stmt_error(stmt));
        return;
    }
    if constexpr (std::is_same_v<T, std::string> || std::is_same_v<T, std::vector<u_char>> || std::is_same_v<T, ::blob>)
    {
        if (rc == MYSQL_NO_DATA) { value.resize(0); return; }
        if (rc == MYSQL_DATA_TRUNCATED && length > bind.buffer_length)
        {
            value.resize(length);
            if constexpr (std::is_same_v<T, ::blob>) bind.buffer = value.data().data();
            else bind.buffer = value.data();
            bind.buffer_length = length;
            if (mysql_stmt_fetch_column(stmt, &bind, 0, 0))
                std::fprintf(stderr, "[MariaDB] full read: %s\n", mysql_stmt_error(stmt));
        }
        value.resize(length);
    }
}

extern MYSQL_BIND make_bind_in(const signed &buffer);
extern MYSQL_BIND make_bind_in(const unsigned &buffer);
extern MYSQL_BIND make_bind_in(const long &buffer);
extern MYSQL_BIND make_bind_in(const long long &buffer);
extern MYSQL_BIND make_bind_in(const float &buffer);
extern MYSQL_BIND make_bind_in(const std::string &buffer);
extern MYSQL_BIND make_bind_in(const std::vector<u_char> &buffer);
extern MYSQL_BIND make_bind_in(const ::blob &buffer);

/*
  ONE UPDATE FOR A WHOLE ROW.

  Saving a player or a world used to send one UPDATE per column: 15 to 20
  prepared statements, each its own transaction and disk flush, for every
  online player every 5 seconds and every loaded world every minute - all on
  the game loop, so the server stalled longer the more people were online.
  peer::persist() and world::save() now collect their columns here and send a
  single statement. The fingerprint (FNV-1a over the column names and values)
  lets the autosave skip rows that have not changed since it last wrote them.
*/
class row_update
{
public:
    row_update(const char *table, const char *key) : table(table), key(key) {}

    void set(const std::string &column, signed v);
    void set(const std::string &column, unsigned v);
    void set(const std::string &column, long long v);
    void set(const std::string &column, float v);
    void set(const std::string &column, const std::string &v);
    void set(const std::string &column, const std::vector<u_char> &v);
    void set(const std::string &column, const ::blob &v);

    std::uint64_t fingerprint() const noexcept { return hash; }
    bool empty() const noexcept { return values.empty(); }

    /** Runs the UPDATE; false when the statement failed. */
    bool execute(const std::string &key_value);

private:
    enum class kind : u_char { i32, u32, i64, f32, text, bytes };
    struct value { std::string column; kind type; signed i{}; unsigned u{}; long long l{}; float f{}; std::string text; std::vector<u_char> bytes; };
    void mix(const void *data, std::size_t size) noexcept;
    value &add(const std::string &column, kind type);

    const char *table;
    const char *key;
    std::vector<value> values;
    std::uint64_t hash{14695981039346656037ull};
};

extern MYSQL_BIND make_bind_out(signed &buffer);
extern MYSQL_BIND make_bind_out(unsigned &buffer);
extern MYSQL_BIND make_bind_out(long &buffer);
extern MYSQL_BIND make_bind_out(long long &buffer);
extern MYSQL_BIND make_bind_out(float &buffer);
extern MYSQL_BIND make_bind_out(std::string &buffer);
extern MYSQL_BIND make_bind_out(std::vector<u_char> &buffer);
extern MYSQL_BIND make_bind_out(::blob &buffer);
