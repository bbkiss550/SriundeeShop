package com.sriundee.preorder.service;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

import java.util.List;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.sriundee.preorder.dto.ProductImageDraft;
import com.sriundee.preorder.service.LocalProductImageReader.ReadProgress;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;

class ProductShippingOptionsTest {
    private static final String POSTER = "[Pre] YENA OFFICIAL CHARACTER YECHUNPAL PLUSH KEYRING\n🚢790 (มัดจำ 350)\n✈️850 (มัดจำ 400)";
    private final ObjectMapper mapper = new ObjectMapper();

    private ObjectNode collapsed(String raw) {
        ObjectNode json = mapper.createObjectNode().put("productName", "YENA OFFICIAL CHARACTER YECHUNPAL PLUSH KEYRING").put("rawText", raw);
        var groups = json.putArray("versions").addObject().put("name", "Standard").putArray("groups");
        groups.addObject().put("name", "ทั่วไป").put("price", 790).put("deposit", 350).putArray("websites").add("ไม่มีเว็บ");
        groups.addObject().put("name", "ทั่วไป").put("price", 850).put("deposit", 400).putArray("websites").add("ไม่มีเว็บ");
        return json;
    }

    private void assertShipping(ProductImageDraft result) {
        assertThat(result.versions()).extracting(v -> v.name()).containsExactly("กลับเรือ", "กลับแอร์");
        var sea = result.versions().get(0).groups().getFirst();
        var air = result.versions().get(1).groups().getFirst();
        assertThat(sea.price()).isEqualByComparingTo("790");
        assertThat(sea.deposit()).isEqualByComparingTo("350");
        assertThat(air.price()).isEqualByComparingTo("850");
        assertThat(air.deposit()).isEqualByComparingTo("400");
        assertThat(sea.websites()).containsExactly("ไม่มีเว็บ");
        assertThat(air.websites()).containsExactly("ไม่มีเว็บ");
    }

    @Test void copiedPosterKeepsSeaAndAirPricesDistinctWithoutGuessingAWebsite() {
        var result = new ProductImageTextParser().parse(POSTER);
        assertShipping(result);
        assertThat(result.rawText()).isEqualTo(POSTER);
    }

    @Test void explicitShippingTextPreservesWebsiteProductVersionAndAbsentDepositDefault() {
        var result = new ProductImageTextParser().parse("Weverse Shop\nPHOTOBOOK ver.\nกลับเรือ ราคา790\nกลับแอร์ ราคา850");
        assertThat(result.versions()).extracting(v -> v.name()).containsExactly("PHOTOBOOK VER. (กลับเรือ)", "PHOTOBOOK VER. (กลับแอร์)");
        assertThat(result.versions().stream().flatMap(v -> v.groups().stream())).allSatisfy(offer -> {
            assertThat(offer.websites()).containsExactly("Weverse Shop");
            assertThat(offer.deposit()).isEqualByComparingTo("0");
        });
    }

    @Test void nonTransportEmojiAndUnlabelledPricesNeverInventShippingChoices() {
        var result = new ProductImageTextParser().parse("🤍ราคา790 (มัดจำ350)\n🤍ราคา850 (มัดจำ400)");
        assertThat(result.versions()).extracting(v -> v.name()).containsExactly("Standard");
        assertThat(result.versions().getFirst().groups()).hasSize(2);
    }

    @Test void shippingPricesShareTheExplicitShopWithoutRequiringAProductVersion() {
        var result = new ProductImageTextParser().parse("Soundwave\n🚢790 (มัดจำ350)\n✈850 (มัดจำ400)");
        assertThat(result.versions()).extracting(v -> v.name()).containsExactly("กลับเรือ", "กลับแอร์");
        assertThat(result.versions().stream().flatMap(v -> v.groups().stream())).allSatisfy(offer ->
                assertThat(offer.websites()).containsExactly("Soundwave"));
    }

    @Test void conflictingAiImageOffersAreRepairedOnlyFromMatchingSourceAmounts() throws Exception {
        var ai = mock(AiApiSettingsService.class);
        var local = mock(LocalProductImageReader.class);
        when(ai.enabled(1)).thenReturn(true);
        when(local.normalizedImage(any())).thenReturn(new byte[]{1});
        when(ai.generateJson(eq(1), anyString(), any(), any(), any(JsonNode.class), any())).thenReturn(collapsed(POSTER));
        var result = new ProductImageAiReader(ai, local, mapper).read(1, new MockMultipartFile("image", new byte[]{1}), new ReadProgress());
        assertShipping(result);
        assertThat(result.readSource()).isEqualTo("AI");
        verify(local, never()).read(any(), any(ReadProgress.class));
    }

    @Test void conflictingAiTextOffersAlsoKeepBothShippingPrices() throws Exception {
        var ai = mock(AiApiSettingsService.class);
        when(ai.enabled(1)).thenReturn(true);
        when(ai.generateJson(eq(1), anyString(), isNull(), isNull(), any(JsonNode.class), any())).thenReturn(collapsed(POSTER));
        var result = new ProductImageAiReader(ai, mock(LocalProductImageReader.class), mapper).parse(1, POSTER, new ReadProgress());
        assertShipping(result);
        assertThat(result.readSource()).isEqualTo("AI");
    }

    @Test void unlabelledOrMismatchedSourceStillTriggersTheExistingDuplicateProtection() throws Exception {
        for (String raw : List.of("ราคา790 (มัดจำ350)\nราคา850 (มัดจำ400)", POSTER.replace("850", "950"))) {
            var ai = mock(AiApiSettingsService.class);
            var local = mock(LocalProductImageReader.class);
            when(ai.enabled(1)).thenReturn(true);
            when(local.normalizedImage(any())).thenReturn(new byte[]{1});
            when(local.read(any(), any(ReadProgress.class))).thenReturn(new ProductImageTextParser().parse(raw));
            when(ai.generateJson(eq(1), anyString(), any(), any(), any(JsonNode.class), any())).thenReturn(collapsed(raw));
            var result = new ProductImageAiReader(ai, local, mapper).read(1, new MockMultipartFile("image", new byte[]{1}), new ReadProgress());
            assertThat(result.readSource()).isEqualTo("OCR");
            verify(local).read(any(), any(ReadProgress.class));
        }
    }
}
