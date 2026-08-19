"""DDL 生成：跨多种方言输出建表语句

支持方言：mysql(MySQL 8.x) / postgresql / oracle / sqlserver / sqlite
输出内容：DROP IF EXISTS 前置语句、CREATE TABLE（列、主键、非空、默认值、注释）、
独立索引 CREATE [UNIQUE] INDEX、外键 ALTER TABLE ADD CONSTRAINT FOREIGN KEY
"""

from __future__ import annotations

from typing import Iterable

from .schemas import ColumnSchema, IndexSchema, ReferenceOut, TableDetail


Dialect = str

# PDM 原始 data_type → 目标方言的类型关键字映射。
# 当 PDM 里已经写了 "varchar(64)" 这类完整类型时，映射找不到就原样返回。
_TYPE_ALIASES: dict[str, dict[str, str]] = {
    "mysql": {
        "int": "INT",
        "integer": "INT",
        "bigint": "BIGINT",
        "smallint": "SMALLINT",
        "tinyint": "TINYINT",
        "float": "FLOAT",
        "double": "DOUBLE",
        "decimal": "DECIMAL",
        "number": "DECIMAL",
        "numeric": "DECIMAL",
        "varchar": "VARCHAR",
        "nvarchar": "VARCHAR",
        "char": "CHAR",
        "nchar": "CHAR",
        "text": "TEXT",
        "longtext": "LONGTEXT",
        "clob": "LONGTEXT",
        "blob": "LONGBLOB",
        "byte": "TINYINT UNSIGNED",
        "bytes": "LONGBLOB",
        "boolean": "TINYINT(1)",
        "bool": "TINYINT(1)",
        "date": "DATE",
        "time": "TIME",
        "datetime": "DATETIME",
        "timestamp": "DATETIME",
        "timestamptz": "DATETIME",
        "xml": "LONGTEXT",
        "uuid": "CHAR(36)",
        "guid": "CHAR(36)",
        "json": "JSON",
    },
    "postgresql": {
        "int": "INTEGER",
        "integer": "INTEGER",
        "bigint": "BIGINT",
        "smallint": "SMALLINT",
        "tinyint": "SMALLINT",
        "float": "REAL",
        "double": "DOUBLE PRECISION",
        "decimal": "NUMERIC",
        "number": "NUMERIC",
        "numeric": "NUMERIC",
        "varchar": "VARCHAR",
        "nvarchar": "VARCHAR",
        "char": "CHAR",
        "nchar": "CHAR",
        "text": "TEXT",
        "longtext": "TEXT",
        "clob": "TEXT",
        "blob": "BYTEA",
        "byte": "SMALLINT",
        "bytes": "BYTEA",
        "boolean": "BOOLEAN",
        "bool": "BOOLEAN",
        "date": "DATE",
        "time": "TIME",
        "datetime": "TIMESTAMP WITHOUT TIME ZONE",
        "timestamp": "TIMESTAMP WITHOUT TIME ZONE",
        "timestamptz": "TIMESTAMP WITH TIME ZONE",
        "xml": "XML",
        "uuid": "UUID",
        "guid": "UUID",
        "json": "JSONB",
    },
    "oracle": {
        "int": "NUMBER(10)",
        "integer": "NUMBER(10)",
        "bigint": "NUMBER(19)",
        "smallint": "NUMBER(5)",
        "tinyint": "NUMBER(3)",
        "float": "FLOAT",
        "double": "FLOAT(126)",
        "decimal": "NUMBER",
        "number": "NUMBER",
        "numeric": "NUMBER",
        "varchar": "VARCHAR2",
        "nvarchar": "NVARCHAR2",
        "varchar2": "VARCHAR2",
        "nvarchar2": "NVARCHAR2",
        "char": "CHAR",
        "nchar": "NCHAR",
        "text": "CLOB",
        "longtext": "CLOB",
        "clob": "CLOB",
        "blob": "BLOB",
        "byte": "NUMBER(3)",
        "bytes": "BLOB",
        "boolean": "NUMBER(1)",
        "bool": "NUMBER(1)",
        "date": "DATE",
        "time": "DATE",
        "datetime": "DATE",
        "timestamp": "TIMESTAMP",
        "timestamptz": "TIMESTAMP WITH TIME ZONE",
        "xml": "XMLTYPE",
        "uuid": "RAW(16)",
        "guid": "RAW(16)",
        "json": "CLOB",
    },
    "sqlserver": {
        "int": "INT",
        "integer": "INT",
        "bigint": "BIGINT",
        "smallint": "SMALLINT",
        "tinyint": "TINYINT",
        "float": "FLOAT",
        "double": "FLOAT",
        "decimal": "DECIMAL",
        "number": "DECIMAL",
        "numeric": "DECIMAL",
        "varchar": "VARCHAR",
        "nvarchar": "NVARCHAR",
        "char": "CHAR",
        "nchar": "NCHAR",
        "text": "NVARCHAR(MAX)",
        "longtext": "NVARCHAR(MAX)",
        "clob": "NVARCHAR(MAX)",
        "blob": "VARBINARY(MAX)",
        "byte": "TINYINT",
        "bytes": "VARBINARY(MAX)",
        "boolean": "BIT",
        "bool": "BIT",
        "date": "DATE",
        "time": "TIME",
        "datetime": "DATETIME2",
        "timestamp": "DATETIME2",
        "timestamptz": "DATETIMEOFFSET",
        "xml": "XML",
        "uuid": "UNIQUEIDENTIFIER",
        "guid": "UNIQUEIDENTIFIER",
        "json": "NVARCHAR(MAX)",
    },
    "sqlite": {
        "int": "INTEGER",
        "integer": "INTEGER",
        "bigint": "INTEGER",
        "smallint": "INTEGER",
        "tinyint": "INTEGER",
        "float": "REAL",
        "double": "REAL",
        "decimal": "NUMERIC",
        "number": "NUMERIC",
        "numeric": "NUMERIC",
        "varchar": "TEXT",
        "nvarchar": "TEXT",
        "char": "TEXT",
        "nchar": "TEXT",
        "text": "TEXT",
        "longtext": "TEXT",
        "clob": "TEXT",
        "blob": "BLOB",
        "byte": "INTEGER",
        "bytes": "BLOB",
        "boolean": "INTEGER",
        "bool": "INTEGER",
        "date": "TEXT",
        "time": "TEXT",
        "datetime": "TEXT",
        "timestamp": "TEXT",
        "timestamptz": "TEXT",
        "xml": "TEXT",
        "uuid": "TEXT",
        "guid": "TEXT",
        "json": "TEXT",
    },
}

VALID_DIALECTS: tuple[str, ...] = tuple(_TYPE_ALIASES.keys())

# 类型名匹配时允许带精度/长度尾部，例如 "varchar(32)" -> 关键字 "varchar"
_BASE_TYPE_STOP = set("( ,\t\n")


def _base_type(raw: str) -> str:
    name = raw.strip().lower()
    buf: list[str] = []
    for ch in name:
        if ch in _BASE_TYPE_STOP:
            break
        buf.append(ch)
    return "".join(buf)


def _map_type(dialect: Dialect, raw: str, length: int | None) -> str:
    if not raw:
        raw = "varchar"
    base = _base_type(raw)
    aliases = _TYPE_ALIASES.get(dialect, _TYPE_ALIASES["mysql"])
    mapped = aliases.get(base)

    # 已带长度的类型如 DECIMAL(18,2)、VARCHAR(64)，原样保留原始尾部
    if len(base) < len(raw.strip()):
        tail = raw.strip()[len(base):]
        if mapped:
            return f"{mapped}{tail}"
        return raw.strip()

    # 不带长度，但 PDM 里单独给出了 length
    if mapped and length and base in ("varchar", "nvarchar", "char", "nchar"):
        if dialect == "sqlite":
            return mapped  # sqlite 不用长度
        if dialect == "postgresql" and mapped == "VARCHAR":
            return f"VARCHAR({length})"
        return f"{mapped}({length})"
    if mapped:
        return mapped
    return raw.strip().upper()


# ---------- 标识符引用（防关键字）----------

def _q(dialect: Dialect, ident: str) -> str:
    if not ident:
        return ident
    if dialect == "mysql":
        return f"`{ident}`"
    if dialect == "sqlserver":
        return f"[{ident}]"
    return f'"{ident}"'


# ---------- 单表 CREATE TABLE ----------

def _column_def(dialect: Dialect, col: ColumnSchema) -> str:
    parts: list[str] = [_q(dialect, col.code), _map_type(dialect, col.data_type, col.length)]
    if not col.nullable:
        parts.append("NOT NULL")
    if col.is_pk and dialect == "sqlite":
        # sqlite 主键直接写在列上可顺带 AUTOINCREMENT 语义
        parts.append("PRIMARY KEY")
    return " ".join(parts)


def ddl_for_table(
    dialect: Dialect,
    table: TableDetail,
    include_drop: bool = True,
    include_comment: bool = True,
    include_indexes: bool = True,
    include_fk: bool = True,
) -> str:
    """生成单表 DDL（可选包含 drop / comment / index / 外键）"""
    dialect = dialect.lower()
    if dialect not in _TYPE_ALIASES:
        raise ValueError(f"不支持的方言：{dialect}。可选值：{', '.join(VALID_DIALECTS)}")

    out: list[str] = []
    tcode = _q(dialect, table.code)

    if include_drop:
        if dialect == "sqlserver":
            out.append(f"IF OBJECT_ID(N'{table.code}', N'U') IS NOT NULL DROP TABLE {tcode};")
        elif dialect == "oracle":
            out.append(f"DECLARE c int; BEGIN SELECT COUNT(*) INTO c FROM USER_TABLES WHERE TABLE_NAME = UPPER('{table.code}'); IF c > 0 THEN EXECUTE IMMEDIATE 'DROP TABLE \"{table.code}\" CASCADE CONSTRAINTS'; END IF; END;\n/")
        elif dialect == "sqlite":
            out.append(f"DROP TABLE IF EXISTS {tcode};")
        else:
            out.append(f"DROP TABLE IF EXISTS {tcode} CASCADE;")

    pk_cols = [c.code for c in table.columns if c.is_pk]
    col_lines = [_column_def(dialect, c) for c in table.columns]
    if pk_cols and dialect != "sqlite":
        pk_name = f"PK_{table.code}"[:63]
        col_lines.append(f"CONSTRAINT {_q(dialect, pk_name)} PRIMARY KEY (" + ", ".join(_q(dialect, c) for c in pk_cols) + ")")

    out.append(f"CREATE TABLE {tcode} (\n  " + ",\n  ".join(col_lines) + "\n);")

    if include_comment:
        header = (table.comment or table.name or "").strip()
        if header:
            if dialect == "mysql":
                safe = header.replace("'", "''")
                out.append(f"ALTER TABLE {tcode} COMMENT = '{safe}';")
            elif dialect == "postgresql":
                safe = header.replace("'", "''")
                out.append(f"COMMENT ON TABLE {tcode} IS '{safe}';")
            elif dialect == "oracle":
                safe = header.replace("'", "''")
                out.append(f"COMMENT ON TABLE {tcode} IS '{safe}';")
            elif dialect == "sqlserver":
                safe = header.replace("'", "''")
                out.append(
                    "EXEC sp_addextendedproperty "
                    f"@name=N'MS_Description', @value=N'{safe}', "
                    f"@level0type=N'SCHEMA', @level0name=N'dbo', "
                    f"@level1type=N'TABLE', @level1name=N'{table.code}';"
                )
            # sqlite 无原生表注释

        for col in table.columns:
            cmt = (col.comment or col.name or "").strip()
            if not cmt:
                continue
            safe = cmt.replace("'", "''")
            c = _q(dialect, col.code)
            if dialect == "mysql":
                # MySQL 列注释重写到列定义最稳，走 MODIFY COLUMN 需要重写类型，用一个覆盖式 ALTER
                typ = _map_type(dialect, col.data_type, col.length)
                null = "NOT NULL" if not col.nullable else "NULL"
                pk_tail = " PRIMARY KEY" if col.is_pk and dialect == "sqlite" else ""
                out.append(f"ALTER TABLE {tcode} MODIFY COLUMN {c} {typ} {null}{pk_tail} COMMENT '{safe}';")
            elif dialect == "postgresql":
                out.append(f"COMMENT ON COLUMN {tcode}.{c} IS '{safe}';")
            elif dialect == "oracle":
                out.append(f"COMMENT ON COLUMN {tcode}.{c} IS '{safe}';")
            elif dialect == "sqlserver":
                out.append(
                    "EXEC sp_addextendedproperty "
                    f"@name=N'MS_Description', @value=N'{safe}', "
                    f"@level0type=N'SCHEMA', @level0name=N'dbo', "
                    f"@level1type=N'TABLE', @level1name=N'{table.code}', "
                    f"@level2type=N'COLUMN', @level2name=N'{col.code}';"
                )

    if include_indexes:
        for idx in table.indexes:
            if not idx.columns:
                continue
            # 主键索引通常在 CREATE TABLE 里写过了，跳过唯一约束且列全等于主键的那一条
            if idx.unique and set(idx.columns) == set(pk_cols):
                continue
            cols_sql = ", ".join(_q(dialect, c) for c in idx.columns)
            idx_name = idx.name or idx.code or f"IDX_{table.code}_{'_'.join(idx.columns)}"
            idx_name = idx_name[:63]
            unique_sql = "UNIQUE " if idx.unique else ""
            out.append(f"CREATE {unique_sql}INDEX {_q(dialect, idx_name)} ON {tcode} ({cols_sql});")

    if include_fk:
        for fk in table.references_out:
            if not fk.joins:
                continue
            child_cols = [_q(dialect, j.column) for j in fk.joins]
            parent_cols = [_q(dialect, j.target_column) for j in fk.joins]
            parent_table = _q(dialect, fk.target_table_id.rsplit(".", 1)[-1] if "." in fk.target_table_id else fk.target_table)
            # target_table_id 是 store 的 UUID/ID，这里优先用引用表的 code：需要父表 code，PDM parser 没直接传进来，
            # 但 ReferenceOut.target_table 存的是 name（中文名），不是 code。回退：在 table 的 joins 里没有 target_code，
            # 就把 target_table 当作中文名不参与 SQL，target_table_id 里如果形如 xxx.<code> 则截尾部，否则原样保留
            # 更稳妥的做法：从调用方 ddl_for_model 传进来 child -> parent code 的映射，这里留一个 hook，外部覆盖 parent_table
            fk_name = (fk.name or f"FK_{table.code}_{fk.target_table_id.rsplit('.', 1)[-1]}")[:63]
            if dialect == "sqlserver":
                on_del = " ON DELETE NO ACTION ON UPDATE NO ACTION"
            elif dialect == "mysql":
                on_del = " ON DELETE RESTRICT ON UPDATE RESTRICT"
            else:
                on_del = ""
            out.append(
                f"ALTER TABLE {tcode} ADD CONSTRAINT {_q(dialect, fk_name)} "
                f"FOREIGN KEY ({', '.join(child_cols)}) "
                f"REFERENCES {parent_table} ({', '.join(parent_cols)}){on_del};"
            )

    return "\n".join(out)


def ddl_for_model(
    dialect: Dialect,
    tables: Iterable[TableDetail],
    *,
    model_name: str = "",
    model_dbms: str = "",
) -> str:
    """整个模型的 DDL：注释头 + 按表分段，外键统一放最后（避免表之间循环依赖）"""
    dialect = dialect.lower()
    if dialect not in _TYPE_ALIASES:
        raise ValueError(f"不支持的方言：{dialect}。可选值：{', '.join(VALID_DIALECTS)}")

    table_list = list(tables)

    header_lines = [
        f"-- DDL for {model_name or 'PDM Model'}  (dialect: {dialect.upper()})",
        f"-- Source PDM DBMS: {model_dbms or 'N/A'}",
        f"-- Tables: {len(table_list)}",
        "-- Generated by pdm-peek",
        "",
    ]

    # 先把建表语句打出来（不含 FK，FK 最后统一打）
    table_blocks: list[str] = []
    fk_blocks: list[str] = []

    # 构造外键父表名 → code 的映射，以便把 ReferenceOut.target_table_id 解析为正确的父表 code
    parent_code_by_id: dict[str, str] = {}
    for t in table_list:
        parent_code_by_id[t.id] = t.code

    for t in table_list:
        body = ddl_for_table(dialect, t, include_drop=True, include_comment=True, include_indexes=True, include_fk=False)
        table_blocks.append(body)

        for fk in t.references_out:
            if not fk.joins:
                continue
            tcode = _q(dialect, t.code)
            child_cols = [_q(dialect, j.column) for j in fk.joins]
            parent_cols = [_q(dialect, j.target_column) for j in fk.joins]
            parent_code = parent_code_by_id.get(fk.target_table_id, fk.target_table.rsplit(".", 1)[-1])
            parent_table = _q(dialect, parent_code)
            fk_name = (fk.name or f"FK_{t.code}_{parent_code}")[:63]
            if dialect == "sqlserver":
                on_del = " ON DELETE NO ACTION ON UPDATE NO ACTION"
            elif dialect == "mysql":
                on_del = " ON DELETE RESTRICT ON UPDATE RESTRICT"
            else:
                on_del = ""
            line = (
                f"ALTER TABLE {tcode} ADD CONSTRAINT {_q(dialect, fk_name)} "
                f"FOREIGN KEY ({', '.join(child_cols)}) "
                f"REFERENCES {parent_table} ({', '.join(parent_cols)}){on_del};"
            )
            fk_blocks.append(line)

    sections = header_lines + ["-- ============================================================", "-- TABLES", "-- ============================================================", ""]
    for b in table_blocks:
        sections.append(b)
        sections.append("")
    if fk_blocks:
        sections.append("-- ============================================================")
        sections.append("-- FOREIGN KEYS")
        sections.append("-- ============================================================")
        sections.append("")
        sections.extend(fk_blocks)
        sections.append("")

    return "\n".join(sections).rstrip() + "\n"
