package com.sriundee.preorder.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.List;
import java.util.Map;

import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.jdbc.core.JdbcTemplate;

import com.sriundee.preorder.service.ProductComparisonService.CatalogProduct;
import com.sriundee.preorder.service.ProductComparisonService.Offer;
import com.sriundee.preorder.service.ProductComparisonService.Reference;
import com.sriundee.preorder.service.ProductComparisonService.Source;
import com.sriundee.preorder.service.ProductComparisonService.SourceItem;

class ProductComparisonServiceTest {
    @TempDir Path directory;

    ProductComparisonService service(Path path) {
        return new ProductComparisonService(mock(JdbcTemplate.class), path.toString());
    }

    Source source(String... names) {
        var items = new java.util.ArrayList<SourceItem>();
        for (int i = 0; i < names.length; i++) items.add(new SourceItem(names[i], new Reference("Orders", i + 2)));
        return new Source(items, Map.of("Orders", items.size()), Instant.EPOCH);
    }

    @Test
    void additionsAndRemovalsChangeComparisonWithoutSnapshotIds() {
        var service = service(directory.resolve("source.xlsx"));
        var source = source("New Album", "LISA [PRESS PLAY CD]");
        var lisa = new CatalogProduct(999, "LISA [PRESS PLAY] CD & LP");
        var first = service.compare(List.of(lisa), List.of(), source);
        assertThat(first.matched()).extracting(ProductComparisonService.ComparisonItem::productId).containsExactly(999);
        assertThat(first.missing()).hasSize(1);
        var second = service.compare(List.of(lisa, new CatalogProduct(1000, "New Album")), List.of(), source);
        assertThat(second.missing()).isEmpty();
        assertThat(second.matched()).hasSize(2);
        var third = service.compare(List.of(new CatalogProduct(1001, "Other Album")), List.of(), source);
        assertThat(third.missing()).hasSize(2);
        assertThat(third.systemOnly()).extracting(CatalogProduct::id).containsExactly(1001);
    }

    @Test
    void doesNotCollapseSignedAlbumsOrDifferentCampaigns() {
        var report = service(directory.resolve("source.xlsx")).compare(List.of(
                new CatalogProduct(1, "SIGNED ALBUM ALLDAY PROJECT The 2nd EP Album 'CRASH'"),
                new CatalogProduct(2, "TWS 2nd Single Album 'TO US'")), List.of(), source(
                "ALLDAY PROJECT The 2nd EP Album 'CRASH'", "TWS 2nd Single Album 'TO US' [LUCKY DRAW]"));
        assertThat(report.missing()).hasSize(2);
        assertThat(report.matched()).isEmpty();
        assertThat(report.systemOnly()).hasSize(2);
    }

    @Test
    void specialVariantWarningDisappearsWhenOptionIsAddedOrExactProductExists() {
        var service = service(directory.resolve("source.xlsx"));
        var source = source("CHAERYEONG 1st Mini Album <Lovesick> (SPECIAL ver.)");
        var product = new CatalogProduct(53, "CHAERYEONG 1st Mini Album [Lovesick]");
        assertThat(service.compare(List.of(product), List.of(), source).variantIssues()).hasSize(1);
        assertThat(service.compare(List.of(product), List.of(new Offer(53, "SPECIAL ver.", "เดี่ยว")), source)
                .variantIssues()).isEmpty();
        var exact = new CatalogProduct(101, "CHAERYEONG 1st Mini Album <Lovesick> (SPECIAL ver.)");
        var result = service.compare(List.of(product, exact), List.of(), source);
        assertThat(result.matched()).extracting(ProductComparisonService.ComparisonItem::productId).containsExactly(101);
        assertThat(result.variantIssues()).isEmpty();
    }

    @Test
    void rereadsWorkbookAndCarriesContinuationRowsWithoutIncludingCopiesOrCustomerDetails() throws Exception {
        Path path = directory.resolve("source.xlsx");
        writeWorkbook(path, "Album One");
        var service = service(path);
        var first = service.readSource();
        assertThat(first.items()).hasSize(2).allSatisfy(item -> assertThat(item.name()).isEqualTo("Album One"));
        assertThat(first.items()).extracting(item -> item.reference().row()).containsExactly(2, 3);
        assertThat(first.sheetRows()).containsEntry("Orders", 2).doesNotContainKey("ชีต7");
        writeWorkbook(path, "Album Two");
        var second = service.readSource();
        assertThat(second.items()).allSatisfy(item -> assertThat(item.name()).isEqualTo("Album Two"));
        assertThat(Files.exists(path)).isTrue();
    }

    @Test
    void missingWorkbookOrWrongLayoutFailsInsteadOfShowingEmptySuccess() throws Exception {
        Path path = directory.resolve("source.xlsx");
        assertThatThrownBy(() -> service(path).readSource()).isInstanceOf(IOException.class);
        try (var workbook = new XSSFWorkbook(); var output = Files.newOutputStream(path)) {
            workbook.createSheet("Other"); workbook.write(output);
        }
        assertThatThrownBy(() -> service(path).readSource()).isInstanceOf(IOException.class).hasMessageContaining("Orders");
    }

    @Test
    void duplicateCatalogueNamesRemainVisibleAndUnicodeDecorationsAreNormalized() {
        var result = service(directory.resolve("source.xlsx")).compare(List.of(
                new CatalogProduct(1, "[Pre] IVE EP Looks Can Kill"),
                new CatalogProduct(2, "IVE EP <Looks Can Kill>")), List.of(), source("IVE EP <Looks Can Kill>"));
        assertThat(result.matched()).hasSize(2);
        assertThat(result.systemOnly()).isEmpty();
        assertThat(ProductComparisonService.normalized("YUJU [𝚏𝚒𝚕𝚎. 07]"))
                .isEqualTo(ProductComparisonService.normalized("YUJU [file. 07]"));
    }

    private void writeWorkbook(Path path, String name) throws Exception {
        try (var workbook = new XSSFWorkbook(); var output = Files.newOutputStream(path)) {
            var sheet = workbook.createSheet("Orders");
            sheet.createRow(0).createCell(2).setCellValue("รายการสินค้า");
            var row = sheet.createRow(1);
            row.createCell(0).setCellValue("@private-customer");
            row.createCell(2).setCellValue(name + "\n1. PHOTOBOOK ver. 1");
            sheet.createRow(2).createCell(2).setCellValue("2. Weverse Albums ver. 1");
            workbook.createSheet("ชีต7").createRow(0).createCell(2).setCellValue(name);
            workbook.write(output);
        }
    }
}
